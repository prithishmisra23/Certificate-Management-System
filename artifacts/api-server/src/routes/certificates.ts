import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db } from "@workspace/db";
import { organizationsTable, certificatesTable, emailLogsTable, templatesTable } from "@workspace/db";
import { eq, and, ilike, inArray, sql, desc } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import nodemailer from "nodemailer";

const router = Router();

async function getOrgId(userId: string): Promise<number | null> {
  const org = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  return org?.id ?? null;
}

function generateCertificateId(orgId: number): string {
  const year = new Date().getFullYear();
  const hash = crypto.randomBytes(6).toString("hex").toUpperCase();
  return `CERT-${year}-${orgId}-${hash}`;
}

function generateVerificationUrl(certId: string): string {
  const domains = process.env.REPLIT_DOMAINS?.split(",")[0] ?? "localhost";
  return `https://${domains}/verify/${certId}`;
}

async function sendEmail(recipientEmail: string, recipientName: string, eventName: string, verificationUrl: string): Promise<boolean> {
  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST ?? "smtp.ethereal.email",
      port: parseInt(process.env.SMTP_PORT ?? "587"),
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: process.env.FROM_EMAIL ?? "certificates@certstack.app",
      to: recipientEmail,
      subject: `Your certificate for ${eventName}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2>Congratulations, ${recipientName}!</h2>
          <p>Your certificate for <strong>${eventName}</strong> is ready.</p>
          <p>
            <a href="${verificationUrl}" style="background:#4f46e5;color:white;padding:12px 24px;text-decoration:none;border-radius:6px;">
              View Certificate
            </a>
          </p>
          <p>You can also verify your certificate at: <a href="${verificationUrl}">${verificationUrl}</a></p>
        </div>
      `,
    });
    return true;
  } catch {
    return false;
  }
}

router.get("/certificates", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const page = parseInt(String(req.query.page ?? "1"));
  const limit = Math.min(parseInt(String(req.query.limit ?? "20")), 100);
  const offset = (page - 1) * limit;
  const search = req.query.search as string | undefined;
  const templateId = req.query.templateId ? parseInt(String(req.query.templateId)) : undefined;

  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });

  let whereConditions = eq(certificatesTable.orgId, orgId);
  if (search) {
    whereConditions = and(whereConditions, ilike(certificatesTable.recipientName, `%${search}%`)) as typeof whereConditions;
  }
  if (templateId) {
    whereConditions = and(whereConditions, eq(certificatesTable.templateId, templateId)) as typeof whereConditions;
  }

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(certificatesTable)
    .where(whereConditions);

  const certs = await db.query.certificatesTable.findMany({
    where: whereConditions,
    limit,
    offset,
    orderBy: [desc(certificatesTable.createdAt)],
  });

  const data = certs.map((c) => ({ ...c, organizationName: org?.name ?? "" }));
  return res.json({ data, total: countResult.count, page, limit });
});

router.post("/certificates/upload-csv", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const { rows, templateId } = req.body;
  if (!Array.isArray(rows) || rows.length === 0) return res.status(400).json({ error: "rows required" });

  const certIds: string[] = [];
  let skipped = 0;

  for (const row of rows) {
    const { name, email, event, issueDate } = row;
    if (!name || !email || !event || !issueDate) { skipped++; continue; }

    const certId = generateCertificateId(orgId);
    const verificationUrl = generateVerificationUrl(certId);

    await db.insert(certificatesTable).values({
      certificateId: certId,
      orgId,
      templateId: templateId ?? null,
      recipientName: name,
      recipientEmail: email,
      eventName: event,
      issueDate,
      verificationUrl,
      emailStatus: "pending",
    });
    certIds.push(certId);
  }

  return res.status(202).json({ accepted: certIds.length, skipped, certificateIds: certIds });
});

router.post("/certificates/send-bulk", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const { certificateIds } = req.body;
  if (!Array.isArray(certificateIds)) return res.status(400).json({ error: "certificateIds required" });

  const certs = await db.query.certificatesTable.findMany({
    where: and(
      eq(certificatesTable.orgId, orgId),
      inArray(certificatesTable.id, certificateIds),
    ),
  });

  let sent = 0;
  let failed = 0;

  for (const cert of certs) {
    const ok = await sendEmail(cert.recipientEmail, cert.recipientName, cert.eventName, cert.verificationUrl);
    if (ok) {
      await db.update(certificatesTable).set({ emailStatus: "sent" }).where(eq(certificatesTable.id, cert.id));
      await db.insert(emailLogsTable).values({ certificateId: cert.id, email: cert.recipientEmail, status: "sent" });
      sent++;
    } else {
      await db.update(certificatesTable).set({ emailStatus: "failed" }).where(eq(certificatesTable.id, cert.id));
      await db.insert(emailLogsTable).values({ certificateId: cert.id, email: cert.recipientEmail, status: "failed" });
      failed++;
    }
  }

  return res.status(202).json({ sent, failed });
});

router.get("/certificates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const id = parseInt(req.params.id);
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.id, id) });
  if (!cert || cert.orgId !== orgId) return res.status(404).json({ error: "Not found" });

  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });
  return res.json({ ...cert, organizationName: org?.name ?? "" });
});

router.post("/certificates/:id/send-email", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const id = parseInt(req.params.id);
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.id, id) });
  if (!cert || cert.orgId !== orgId) return res.status(404).json({ error: "Not found" });

  const ok = await sendEmail(cert.recipientEmail, cert.recipientName, cert.eventName, cert.verificationUrl);
  if (ok) {
    await db.update(certificatesTable).set({ emailStatus: "sent" }).where(eq(certificatesTable.id, id));
    await db.insert(emailLogsTable).values({ certificateId: id, email: cert.recipientEmail, status: "sent" });
    return res.json({ success: true, message: "Email sent successfully" });
  } else {
    await db.update(certificatesTable).set({ emailStatus: "failed" }).where(eq(certificatesTable.id, id));
    await db.insert(emailLogsTable).values({ certificateId: id, email: cert.recipientEmail, status: "failed" });
    return res.json({ success: false, message: "Email delivery failed" });
  }
});

router.delete("/certificates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const id = parseInt(req.params.id);
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.id, id) });
  if (!cert || cert.orgId !== orgId) return res.status(404).json({ error: "Not found" });

  await db.delete(certificatesTable).where(eq(certificatesTable.id, id));
  return res.status(204).send();
});

export default router;
