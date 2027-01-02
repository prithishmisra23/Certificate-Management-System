import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db, organizationsTable, certificatesTable, emailLogsTable, templatesTable } from "@workspace/db";
import { eq, and, ilike, inArray, notInArray, ne, sql, desc, isNull } from "drizzle-orm";
import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { buildCertificateHtml } from "../lib/certificatePage";
import { CERTIFICATE_HTML_CSP, DEFAULT_TEMPLATE_HTML } from "../lib/certificateRender";
import { linkedInAddUrl } from "../lib/certificateLinks";
import { renderCertificatePdf, renderCertificatePng } from "../lib/certificatePdf";
import archiver from "archiver";
import fs from "node:fs";
import { exportJobsTable, emailAccountsTable } from "@workspace/db";
import { isGmailOAuthEnabled, sendViaGmail } from "../lib/gmailSend";
import { runExportJob, exportFilePath, type ExportFilters } from "../lib/exportJob";
import { getOrgDailyQuotaStatus } from "../lib/emailQuota";

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function getOrgId(userId: string): Promise<number | null> {
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.clerkUserId, userId) });
  return org?.id ?? null;
}

function generateCertificateId(orgId: number): string {
  return `CERT-${new Date().getFullYear()}-${orgId}-${crypto.randomBytes(16).toString("hex").toUpperCase()}`;
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function generateVerificationUrl(certId: string): string {
  const configured = process.env.APP_URL ?? process.env.PUBLIC_APP_URL ?? "http://localhost:5173";
  const base = new URL(configured);
  if (!["http:", "https:"].includes(base.protocol)) throw new Error("APP_URL must use HTTP or HTTPS");
  return new URL(`/verify/${encodeURIComponent(certId)}`, base).toString();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function certificateEmailHtml(recipientName: string, eventName: string, verificationUrl: string): string {
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto"><h2>Congratulations, ${escapeHtml(recipientName)}!</h2><p>Your certificate for <strong>${escapeHtml(eventName)}</strong> is ready.</p><p><a href="${escapeHtml(verificationUrl)}">View and verify certificate</a></p></div>`;
}

// Sends from the organization's connected Gmail account when enabled and connected,
// otherwise falls back to the SMTP settings in the environment.
async function sendEmail(orgId: number, recipientEmail: string, recipientName: string, eventName: string, verificationUrl: string): Promise<void> {
  const subject = `Your certificate for ${eventName}`;
  const html = certificateEmailHtml(recipientName, eventName, verificationUrl);

  if (isGmailOAuthEnabled()) {
    const account = await db.query.emailAccountsTable.findFirst({ where: eq(emailAccountsTable.orgId, orgId) });
    if (account && account.provider === "gmail") {
      await sendViaGmail({ email: account.email, refreshToken: account.refreshToken }, { to: recipientEmail, subject, html });
      return;
    }
  }

  const { SMTP_HOST, SMTP_USER, SMTP_PASS, FROM_EMAIL } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !FROM_EMAIL) {
    throw new Error("Email sending is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS, and FROM_EMAIL)");
  }
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST, port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true", auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  await transporter.sendMail({ from: FROM_EMAIL, to: recipientEmail, subject, html });
}

router.get("/certificates", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? "20"), 10) || 20));
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : undefined;
  const templateId = req.query.templateId ? Number.parseInt(String(req.query.templateId), 10) : undefined;
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });
  let whereConditions = eq(certificatesTable.orgId, orgId);
  if (search) whereConditions = and(whereConditions, ilike(certificatesTable.recipientName, `%${search}%`)) as typeof whereConditions;
  if (templateId && Number.isInteger(templateId)) whereConditions = and(whereConditions, eq(certificatesTable.templateId, templateId)) as typeof whereConditions;
  const [countResult] = await db.select({ count: sql<number>`count(*)::int` }).from(certificatesTable).where(whereConditions);
  const certs = await db.query.certificatesTable.findMany({ where: whereConditions, limit, offset: (page - 1) * limit, orderBy: [desc(certificatesTable.createdAt)] });
  return res.json({ data: certs.map((c) => ({ ...c, organizationName: org?.name ?? "" })), total: countResult.count, page, limit });
});

router.get("/certificates/email-quota", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const status = await getOrgDailyQuotaStatus(orgId);
  return res.json(status);
});

// ---- every certificate as a PDF inside one zip -----------------------------

function fileSlug(name: string): string {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "certificate";
}

router.get("/certificates/export/zip", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const MAX = 200;
  const format = req.query.format === "png" ? "png" : "pdf";
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";
  const templateId = req.query.templateId ? Number.parseInt(String(req.query.templateId), 10) : undefined;
  const ids = typeof req.query.ids === "string" && req.query.ids.trim()
    ? req.query.ids.split(",").map((x) => Number.parseInt(x, 10)).filter((n) => Number.isInteger(n)).slice(0, MAX)
    : undefined;

  let where = eq(certificatesTable.orgId, orgId);
  if (search) where = and(where, ilike(certificatesTable.recipientName, `%${search}%`)) as typeof where;
  if (templateId && Number.isInteger(templateId)) where = and(where, eq(certificatesTable.templateId, templateId)) as typeof where;
  if (ids && ids.length) where = and(where, inArray(certificatesTable.id, ids)) as typeof where;

  const certs = await db.query.certificatesTable.findMany({ where, limit: MAX + 1, orderBy: [desc(certificatesTable.createdAt)] });
  const live = certs.filter((c) => !c.revokedAt);
  if (live.length === 0) return res.status(404).json({ error: "No certificates to export" });
  if (live.length > MAX) {
    return res.status(400).json({ error: `Too many certificates (${live.length}) — export at most ${MAX} at a time; use search or a template filter` });
  }

  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });

  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", 'attachment; filename="certificates.zip"');

  const archive = archiver("zip", { zlib: { level: 6 } });
  archive.on("warning", (err) => req.log.warn({ err }, "certificate zip warning"));
  archive.on("error", (err) => {
    req.log.error({ err }, "certificate zip error");
    if (!res.headersSent) res.status(500).json({ error: "Could not build the zip" });
    else res.end();
  });
  archive.pipe(res);

  try {
    for (const cert of live) {
      const html = await buildCertificateHtml(cert, org?.name ?? "", { inlineAssets: true });
      const file = format === "png" ? await renderCertificatePng(html) : await renderCertificatePdf(html);
      archive.append(file, { name: `${fileSlug(cert.recipientName)}-${cert.certificateId}.${format}` });
    }
    await archive.finalize();
  } catch (error) {
    req.log.error({ err: error }, "Certificate zip failed");
    archive.abort();
    if (!res.headersSent) res.status(503).json({ error: "PDF rendering is unavailable; check the Chrome install (CHROME_PATH)" });
    else res.end();
  }
  return;
});

router.get("/certificates/:id/certificate.png", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid certificate ID" });
  const cert = await db.query.certificatesTable.findFirst({ where: and(eq(certificatesTable.id, id), eq(certificatesTable.orgId, orgId)) });
  if (!cert) return res.status(404).json({ error: "Not found" });
  if (cert.revokedAt) return res.status(410).json({ error: "Certificate revoked" });
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });
  try {
    const html = await buildCertificateHtml(cert, org?.name ?? "", { inlineAssets: true });
    const png = await renderCertificatePng(html);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Disposition", `attachment; filename="${cert.certificateId}.png"`);
    return res.send(png);
  } catch (error) {
    req.log.error({ err: error }, "Certificate PNG failed");
    return res.status(503).json({ error: "Image rendering is unavailable; check the Chrome install (CHROME_PATH)" });
  }
});

// ---- background export jobs (more than 200 certificates) -------------------

function readExportFilters(body: Record<string, unknown> | undefined): ExportFilters {
  const filters: ExportFilters = {};
  const b = body ?? {};
  if (typeof b.search === "string" && b.search.trim()) filters.search = b.search.trim().slice(0, 120);
  if (b.templateId != null && b.templateId !== "") {
    const t = Number(b.templateId);
    if (Number.isInteger(t) && t > 0) filters.templateId = t;
  }
  if (Array.isArray(b.ids)) {
    filters.ids = b.ids.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 20_000);
  }
  if (b.format === "png") filters.format = "png";
  return filters;
}

router.post("/certificates/export/jobs", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const filters = readExportFilters(req.body);
  const [job] = await db.insert(exportJobsTable).values({ orgId, status: "pending", filters }).returning();
  // start the work in the background; the request returns at once
  void runExportJob(job.id, orgId, filters).catch((err) => req.log.error({ err, jobId: job.id }, "Export job crashed"));
  return res.status(202).json({ id: job.id, status: job.status, total: 0, done: 0 });
});

router.get("/certificates/export/jobs/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid job ID" });
  const job = await db.query.exportJobsTable.findFirst({ where: and(eq(exportJobsTable.id, id), eq(exportJobsTable.orgId, orgId)) });
  if (!job) return res.status(404).json({ error: "Job not found" });
  return res.json({
    id: job.id, status: job.status, total: job.total, done: job.done, error: job.error,
    sizeBytes: job.sizeBytes, createdAt: job.createdAt, finishedAt: job.finishedAt,
    downloadUrl: job.status === "done" ? `/api/certificates/export/jobs/${job.id}/download` : null,
  });
});

router.get("/certificates/export/jobs/:id/download", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid job ID" });
  const job = await db.query.exportJobsTable.findFirst({ where: and(eq(exportJobsTable.id, id), eq(exportJobsTable.orgId, orgId)) });
  if (!job) return res.status(404).json({ error: "Job not found" });
  if (job.status !== "done") return res.status(409).json({ error: "Export is not ready yet" });
  const filePath = exportFilePath(job.id);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: "Export file is gone; run the export again" });
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${job.fileName ?? `certificates-${job.id}.zip`}"`);
  fs.createReadStream(filePath).pipe(res);
  return;
});

router.post("/certificates/upload-csv", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const { rows, templateId } = req.body ?? {};
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 10_000) return res.status(400).json({ error: "rows must contain between 1 and 10,000 records" });
  const selectedTemplateId = templateId == null ? null : Number(templateId);
  let templateHtmlSnapshot = DEFAULT_TEMPLATE_HTML;
  if (selectedTemplateId !== null) {
    if (!Number.isInteger(selectedTemplateId) || selectedTemplateId <= 0) return res.status(400).json({ error: "Invalid templateId" });
    const template = await db.query.templatesTable.findFirst({ where: and(eq(templatesTable.id, selectedTemplateId), eq(templatesTable.orgId, orgId)) });
    if (!template) return res.status(400).json({ error: "Template does not belong to this organization" });
    templateHtmlSnapshot = template.templateHtml;
  }
  const validRows = rows.filter((row: any) =>
    typeof row?.name === "string" && row.name.trim().length > 0 && row.name.length <= 200 &&
    typeof row?.email === "string" && emailPattern.test(row.email.trim()) &&
    typeof row?.event === "string" && row.event.trim().length > 0 && row.event.length <= 200 &&
    typeof row?.issueDate === "string" && isValidIsoDate(row.issueDate)
  );
  const values = validRows.map((row: any) => {
    const certificateId = generateCertificateId(orgId);
    return {
      certificateId, orgId, templateId: selectedTemplateId, templateHtmlSnapshot,
      recipientName: row.name.trim(), recipientEmail: row.email.trim().toLowerCase(),
      eventName: row.event.trim(), issueDate: row.issueDate,
      verificationUrl: generateVerificationUrl(certificateId), emailStatus: "pending" as const,
    };
  });
  const inserted = await db.transaction(async (tx) => {
    const created: Array<{ id: number; certificateId: string }> = [];
    for (let offset = 0; offset < values.length; offset += 500) {
      const batch = values.slice(offset, offset + 500);
      const result = await tx.insert(certificatesTable).values(batch).returning({
        id: certificatesTable.id,
        certificateId: certificatesTable.certificateId,
      });
      created.push(...result);
    }
    return created;
  });
  return res.status(202).json({
    accepted: inserted.length,
    skipped: rows.length - inserted.length,
    certificateIds: inserted.map((item) => item.certificateId),
    certificateDatabaseIds: inserted.map((item) => item.id),
  });
});

router.post("/certificates/send-bulk", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const { certificateIds, resend } = req.body ?? {};
  if (!Array.isArray(certificateIds) || certificateIds.length > 500 || certificateIds.some((id: unknown) => !Number.isInteger(id))) {
    return res.status(400).json({ error: "certificateIds must be an array of at most 500 integer IDs" });
  }
  const uniqueIds = Array.from(new Set(certificateIds as number[]));
  const allMatching = uniqueIds.length
    ? await db.query.certificatesTable.findMany({
        where: and(
          eq(certificatesTable.orgId, orgId),
          inArray(certificatesTable.id, uniqueIds),
          isNull(certificatesTable.revokedAt),
        ),
      })
    : [];

  const withEmail = allMatching.filter((c) => c.recipientEmail.trim().length > 0);
  const skippedNoEmail = allMatching.length - withEmail.length;
  const eligible = resend === true ? withEmail : withEmail.filter((c) => c.emailStatus !== "sent");
  const skippedAlreadySent = withEmail.length - eligible.length;

  if (eligible.length === 0) {
    const quota = await getOrgDailyQuotaStatus(orgId);
    return res.status(202).json({ sent: 0, failed: 0, skippedAlreadySent, skippedNoEmail, skippedQuota: 0, quota });
  }

  const quotaBefore = await getOrgDailyQuotaStatus(orgId);
  if (quotaBefore.remaining <= 0) {
    return res.status(429).json({
      error: `Daily email quota reached (${quotaBefore.used}/${quotaBefore.quota} sent today). Try again tomorrow or upgrade your plan.`,
      quotaExceeded: true,
      quota: quotaBefore,
    });
  }

  const toSend = eligible.slice(0, quotaBefore.remaining);
  const skippedQuota = eligible.length - toSend.length;

  let sent = 0;
  let failed = 0;
  for (const cert of toSend) {
    let status: "sent" | "failed" = "failed";
    try {
      await sendEmail(orgId, cert.recipientEmail, cert.recipientName, cert.eventName, cert.verificationUrl);
      status = "sent";
      sent++;
    } catch (error) {
      failed++;
      req.log.warn({ err: error, certificateId: cert.certificateId }, "Certificate email failed");
    }
    await db.update(certificatesTable).set({ emailStatus: status }).where(eq(certificatesTable.id, cert.id));
    await db.insert(emailLogsTable).values({ certificateId: cert.id, email: cert.recipientEmail, status });
  }

  const quotaAfter = await getOrgDailyQuotaStatus(orgId);
  return res.status(202).json({
    sent,
    failed,
    skippedAlreadySent,
    skippedNoEmail,
    skippedQuota,
    quota: quotaAfter,
  });
});

// ---- send pending (and failed) certificate emails in batches of 100 ----------

router.post("/certificates/send-pending", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const requestedBatch = Math.min(100, Math.max(1, Number(req.body?.batchSize) || 100));
  const rawExclude = Array.isArray(req.body?.excludeIds) ? req.body.excludeIds : [];
  const excludeIds = rawExclude
    .map((x: unknown) => Number(x))
    .filter((n: number) => Number.isInteger(n) && n > 0)
    .slice(0, 5000);

  let pendingWhere = and(
    eq(certificatesTable.orgId, orgId),
    inArray(certificatesTable.emailStatus, ["pending", "failed"]),
    isNull(certificatesTable.revokedAt),
    sql`${certificatesTable.recipientEmail} <> ''`,
  );
  if (excludeIds.length > 0) {
    pendingWhere = and(pendingWhere, notInArray(certificatesTable.id, excludeIds));
  }

  const quotaBefore = await getOrgDailyQuotaStatus(orgId);
  if (quotaBefore.remaining <= 0) {
    const [rest] = await db.select({ count: sql<number>`count(*)::int` }).from(certificatesTable).where(pendingWhere);
    return res.status(429).json({
      error: `Daily email quota reached (${quotaBefore.used}/${quotaBefore.quota} sent today). Try again tomorrow or upgrade your plan.`,
      processed: 0,
      sent: 0,
      failed: 0,
      remaining: rest?.count ?? 0,
      attemptedIds: [],
      quotaExceeded: true,
      quota: quotaBefore,
    });
  }

  const batchSize = Math.min(requestedBatch, quotaBefore.remaining);
  const certs = await db.query.certificatesTable.findMany({
    where: pendingWhere,
    limit: batchSize,
    orderBy: [desc(certificatesTable.createdAt)],
  });

  let sent = 0;
  let failed = 0;
  const attemptedIds: number[] = [];
  for (const cert of certs) {
    attemptedIds.push(cert.id);
    let status: "sent" | "failed" = "failed";
    try {
      await sendEmail(orgId, cert.recipientEmail, cert.recipientName, cert.eventName, cert.verificationUrl);
      status = "sent";
      sent++;
    } catch (error) {
      failed++;
      req.log.warn({ err: error, certificateId: cert.certificateId }, "Certificate email failed");
    }
    await db.update(certificatesTable).set({ emailStatus: status }).where(eq(certificatesTable.id, cert.id));
    await db.insert(emailLogsTable).values({ certificateId: cert.id, email: cert.recipientEmail, status });
  }

  const allExcluded = [...excludeIds, ...attemptedIds];
  let remainingWhere = and(
    eq(certificatesTable.orgId, orgId),
    inArray(certificatesTable.emailStatus, ["pending", "failed"]),
    isNull(certificatesTable.revokedAt),
    sql`${certificatesTable.recipientEmail} <> ''`,
  );
  if (allExcluded.length > 0) {
    remainingWhere = and(remainingWhere, notInArray(certificatesTable.id, allExcluded.slice(0, 5000)));
  }

  const [rest] = await db.select({ count: sql<number>`count(*)::int` }).from(certificatesTable).where(remainingWhere);
  const quotaAfter = await getOrgDailyQuotaStatus(orgId);
  return res.json({
    processed: certs.length,
    sent,
    failed,
    remaining: rest?.count ?? 0,
    attemptedIds,
    quotaExceeded: quotaAfter.remaining <= 0 && (rest?.count ?? 0) > 0,
    quota: quotaAfter,
  });
});

router.get("/certificates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid certificate ID" });
  const cert = await db.query.certificatesTable.findFirst({ where: and(eq(certificatesTable.id, id), eq(certificatesTable.orgId, orgId)) });
  if (!cert) return res.status(404).json({ error: "Not found" });
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });
  return res.json({ ...cert, organizationName: org?.name ?? "" });
});

router.post("/certificates/:id/send-email", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid certificate ID" });
  const cert = await db.query.certificatesTable.findFirst({ where: and(eq(certificatesTable.id, id), eq(certificatesTable.orgId, orgId)) });
  if (!cert) return res.status(404).json({ error: "Not found" });
  if (cert.revokedAt) return res.status(409).json({ error: "Revoked certificates cannot be re-sent" });
  if (!cert.recipientEmail.trim()) return res.status(400).json({ success: false, message: "Recipient has no email address" });

  const quota = await getOrgDailyQuotaStatus(orgId);
  if (quota.remaining <= 0) {
    return res.status(429).json({
      success: false,
      message: `Daily email quota reached (${quota.used}/${quota.quota} sent today). Try again tomorrow or upgrade your plan.`,
      quota,
    });
  }

  try {
    await sendEmail(orgId, cert.recipientEmail, cert.recipientName, cert.eventName, cert.verificationUrl);
    await db.update(certificatesTable).set({ emailStatus: "sent" }).where(eq(certificatesTable.id, id));
    await db.insert(emailLogsTable).values({ certificateId: id, email: cert.recipientEmail, status: "sent" });
    return res.json({ success: true, message: "Email sent successfully" });
  } catch (error) {
    await db.update(certificatesTable).set({ emailStatus: "failed" }).where(eq(certificatesTable.id, id));
    await db.insert(emailLogsTable).values({ certificateId: id, email: cert.recipientEmail, status: "failed" });
    req.log.warn({ err: error, certificateId: cert.certificateId }, "Certificate email failed");
    return res.status(503).json({ success: false, message: "Email delivery failed; verify SMTP configuration and retry" });
  }
});

router.delete("/certificates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  const cert = await db.query.certificatesTable.findFirst({ where: and(eq(certificatesTable.id, id), eq(certificatesTable.orgId, orgId)) });
  if (!cert) return res.status(404).json({ error: "Not found" });
  await db.update(certificatesTable)
    .set({ revokedAt: new Date() })
    .where(and(eq(certificatesTable.id, id), eq(certificatesTable.orgId, orgId)));
  return res.status(204).send();
});

// ---- quick generate: names typed by hand (email optional) -----------------

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

router.post("/certificates/generate", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const body = req.body ?? {};
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0 || rows.length > 1000) {
    return res.status(400).json({ error: "rows must contain between 1 and 1000 recipients" });
  }

  let templateId: number | null = null;
  let templateHtmlSnapshot = DEFAULT_TEMPLATE_HTML;
  if (body.templateId != null && body.templateId !== "") {
    templateId = Number(body.templateId);
    if (!Number.isInteger(templateId) || templateId <= 0) return res.status(400).json({ error: "Invalid templateId" });
    const template = await db.query.templatesTable.findFirst({ where: and(eq(templatesTable.id, templateId), eq(templatesTable.orgId, orgId)) });
    if (!template) return res.status(400).json({ error: "Template does not belong to this organization" });
    templateHtmlSnapshot = template.templateHtml;
  }

  const defaultEvent = typeof body.eventName === "string" && body.eventName.trim() ? body.eventName.trim().slice(0, 200) : "Certificate";
  const defaultDate = typeof body.issueDate === "string" && isValidIsoDate(body.issueDate) ? body.issueDate : todayIso();

  const clean = rows
    .map((row: any) => ({
      name: typeof row?.name === "string" ? row.name.trim().slice(0, 200) : "",
      email: typeof row?.email === "string" ? row.email.trim().toLowerCase() : "",
      event: typeof row?.event === "string" && row.event.trim() ? row.event.trim().slice(0, 200) : defaultEvent,
      issueDate: typeof row?.issueDate === "string" && isValidIsoDate(row.issueDate) ? row.issueDate : defaultDate,
    }))
    .filter((row: { name: string; email: string }) => row.name.length > 0 && (row.email === "" || emailPattern.test(row.email)));

  if (clean.length === 0) return res.status(400).json({ error: "No valid recipients: every row needs a name (email optional)" });

  const values = clean.map((row: { name: string; email: string; event: string; issueDate: string }) => {
    const certificateId = generateCertificateId(orgId);
    return {
      certificateId, orgId, templateId, templateHtmlSnapshot,
      recipientName: row.name, recipientEmail: row.email,
      eventName: row.event, issueDate: row.issueDate,
      verificationUrl: generateVerificationUrl(certificateId), emailStatus: "pending" as const,
    };
  });

  const inserted = await db.insert(certificatesTable).values(values).returning({
    id: certificatesTable.id,
    certificateId: certificatesTable.certificateId,
    recipientName: certificatesTable.recipientName,
    recipientEmail: certificatesTable.recipientEmail,
    eventName: certificatesTable.eventName,
    issueDate: certificatesTable.issueDate,
    verificationUrl: certificatesTable.verificationUrl,
  });

  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });

  return res.status(201).json({
    created: inserted.map((c) => ({
      ...c,
      certificateUrl: `/api/verify/${encodeURIComponent(c.certificateId)}/certificate`,
      pdfUrl: `/api/verify/${encodeURIComponent(c.certificateId)}/certificate.pdf`,
      pngUrl: `/api/verify/${encodeURIComponent(c.certificateId)}/certificate.png`,
      linkedInUrl: linkedInAddUrl(c, org?.name ?? ""),
    })),
    skipped: rows.length - inserted.length,
  });
});

// ---- printable certificate HTML (owner) -----------------------------------

router.get("/certificates/:id/certificate", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid certificate ID" });
  const cert = await db.query.certificatesTable.findFirst({ where: and(eq(certificatesTable.id, id), eq(certificatesTable.orgId, orgId)) });
  if (!cert) return res.status(404).json({ error: "Not found" });
  if (cert.revokedAt) return res.status(410).json({ error: "Certificate revoked" });
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });
  const html = await buildCertificateHtml(cert, org?.name ?? "");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Security-Policy", CERTIFICATE_HTML_CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  return res.send(html);
});

// ---- the same certificate as a PDF, made on the server ----------------------

router.get("/certificates/:id/certificate.pdf", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid certificate ID" });
  const cert = await db.query.certificatesTable.findFirst({ where: and(eq(certificatesTable.id, id), eq(certificatesTable.orgId, orgId)) });
  if (!cert) return res.status(404).json({ error: "Not found" });
  if (cert.revokedAt) return res.status(410).json({ error: "Certificate revoked" });
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });
  try {
    const html = await buildCertificateHtml(cert, org?.name ?? "", { inlineAssets: true });
    const pdf = await renderCertificatePdf(html);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${cert.certificateId}.pdf"`);
    return res.send(pdf);
  } catch (error) {
    req.log.error({ err: error }, "Certificate PDF failed");
    return res.status(503).json({ error: "PDF rendering is unavailable; check the Chrome install (CHROME_PATH)" });
  }
});

export default router;
