import { Router } from "express";
import { db } from "@workspace/db";
import { certificatesTable, organizationsTable, templatesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { renderCertificatePage, DEFAULT_TEMPLATE_HTML } from "../lib/certificateRender";

const router = Router();

router.get("/verify/:certificateId", async (req, res) => {
  const { certificateId } = req.params;

  // Prevent enumeration: validate format loosely
  if (!certificateId || certificateId.length < 10) {
    return res.status(404).json({ error: "Certificate not found" });
  }

  const cert = await db.query.certificatesTable.findFirst({
    where: eq(certificatesTable.certificateId, certificateId),
  });

  if (!cert || cert.revokedAt) {
    return res.status(404).json({ error: "Certificate not found" });
  }

  const org = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.id, cert.orgId),
  });

  const [issueYear, issueMonth] = cert.issueDate.split("-").map(Number);
  const eventEncoded = encodeURIComponent(cert.eventName);
  const orgEncoded = encodeURIComponent(org?.name ?? "");
  const linkedInUrl = `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${eventEncoded}&organizationName=${orgEncoded}&issueYear=${issueYear}&issueMonth=${issueMonth}&certUrl=${encodeURIComponent(cert.verificationUrl)}&certId=${encodeURIComponent(cert.certificateId)}`;

  return res.json({
    valid: true,
    certificateId: cert.certificateId,
    recipientName: cert.recipientName,
    issuerOrganization: org?.name ?? "Unknown",
    eventName: cert.eventName,
    issueDate: cert.issueDate,
    fileUrl: cert.fileUrl,
    linkedInUrl,
  });
});

// Printable certificate page for a valid certificate (public, like the verify page).
router.get("/verify/:certificateId/certificate", async (req, res) => {
  const { certificateId } = req.params;
  if (!certificateId || certificateId.length < 10) {
    return res.status(404).type("text/plain").send("Certificate not found");
  }
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.certificateId, certificateId) });
  if (!cert || cert.revokedAt) {
    return res.status(404).type("text/plain").send("Certificate not found");
  }
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, cert.orgId) });
  const template = cert.templateId
    ? await db.query.templatesTable.findFirst({ where: eq(templatesTable.id, cert.templateId) })
    : null;
  const html = renderCertificatePage(template?.templateHtml ?? DEFAULT_TEMPLATE_HTML, {
    name: cert.recipientName, event: cert.eventName, date: cert.issueDate,
    certId: cert.certificateId, org: org?.name ?? "", verifyUrl: cert.verificationUrl,
  });
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.send(html);
});

export default router;
