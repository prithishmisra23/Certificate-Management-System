import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db, organizationsTable, certificatesTable, emailLogsTable, templatesTable } from "@workspace/db";
import { eq, and, ilike, inArray, sql, desc, isNull } from "drizzle-orm";
import crypto from "node:crypto";
import nodemailer from "nodemailer";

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
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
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

async function sendEmail(recipientEmail: string, recipientName: string, eventName: string, verificationUrl: string): Promise<void> {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, FROM_EMAIL } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !FROM_EMAIL) throw new Error("SMTP_HOST, SMTP_USER, SMTP_PASS and FROM_EMAIL are required");
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST, port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true", auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  await transporter.sendMail({
    from: FROM_EMAIL, to: recipientEmail, subject: `Your certificate for ${eventName}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto"><h2>Congratulations, ${escapeHtml(recipientName)}!</h2><p>Your certificate for <strong>${escapeHtml(eventName)}</strong> is ready.</p><p><a href="${escapeHtml(verificationUrl)}">View and verify certificate</a></p></div>`,
  });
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

router.post("/certificates/upload-csv", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const { rows, templateId } = req.body ?? {};
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 10_000) return res.status(400).json({ error: "rows must contain between 1 and 10,000 records" });
  const selectedTemplateId = templateId == null ? null : Number(templateId);
  if (selectedTemplateId !== null) {
    if (!Number.isInteger(selectedTemplateId) || selectedTemplateId <= 0) return res.status(400).json({ error: "Invalid templateId" });
    const template = await db.query.templatesTable.findFirst({ where: and(eq(templatesTable.id, selectedTemplateId), eq(templatesTable.orgId, orgId)) });
    if (!template) return res.status(400).json({ error: "Template does not belong to this organization" });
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
      certificateId, orgId, templateId: selectedTemplateId,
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
  const { certificateIds } = req.body ?? {};
  if (!Array.isArray(certificateIds) || certificateIds.length > 500 || certificateIds.some((id: unknown) => !Number.isInteger(id))) return res.status(400).json({ error: "certificateIds must be an array of at most 500 integer IDs" });
  const certs = certificateIds.length ? await db.query.certificatesTable.findMany({ where: and(eq(certificatesTable.orgId, orgId), inArray(certificatesTable.id, certificateIds), isNull(certificatesTable.revokedAt)) }) : [];
  let sent = 0;
  let failed = 0;
  for (const cert of certs) {
    let status: "sent" | "failed" = "failed";
    try { await sendEmail(cert.recipientEmail, cert.recipientName, cert.eventName, cert.verificationUrl); status = "sent"; sent++; }
    catch (error) { failed++; req.log.warn({ err: error, certificateId: cert.certificateId }, "Certificate email failed"); }
    await db.update(certificatesTable).set({ emailStatus: status }).where(eq(certificatesTable.id, cert.id));
    await db.insert(emailLogsTable).values({ certificateId: cert.id, email: cert.recipientEmail, status });
  }
  return res.status(202).json({ sent, failed });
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
  const cert = await db.query.certificatesTable.findFirst({ where: and(eq(certificatesTable.id, id), eq(certificatesTable.orgId, orgId)) });
  if (!cert) return res.status(404).json({ error: "Not found" });
  if (cert.revokedAt) return res.status(409).json({ error: "Revoked certificates cannot be re-sent" });
  try {
    await sendEmail(cert.recipientEmail, cert.recipientName, cert.eventName, cert.verificationUrl);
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

export default router;
