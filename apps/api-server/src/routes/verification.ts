import { Router } from "express";
import { db } from "@workspace/db";
import { certificatesTable, organizationsTable, templatesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { buildCertificateHtml } from "../lib/certificatePage";
import { renderCertificatePdf, renderCertificatePng } from "../lib/certificatePdf";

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
  const html = await buildCertificateHtml(cert, org?.name ?? "");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.send(html);
});

// The same certificate as a PNG image (public).
router.get("/verify/:certificateId/certificate.png", async (req, res) => {
  const { certificateId } = req.params;
  if (!certificateId || certificateId.length < 10) return res.status(404).json({ error: "Certificate not found" });
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.certificateId, certificateId) });
  if (!cert || cert.revokedAt) return res.status(404).json({ error: "Certificate not found" });
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, cert.orgId) });
  try {
    const html = await buildCertificateHtml(cert, org?.name ?? "");
    const png = await renderCertificatePng(html);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Disposition", `inline; filename="${cert.certificateId}.png"`);
    return res.send(png);
  } catch (error) {
    req.log.error({ err: error }, "Certificate PNG failed");
    return res.status(503).json({ error: "Image rendering is unavailable; check the Chrome install (CHROME_PATH)" });
  }
});

// The same certificate as a PDF (public, like the verify page).
router.get("/verify/:certificateId/certificate.pdf", async (req, res) => {
  const { certificateId } = req.params;
  if (!certificateId || certificateId.length < 10) {
    return res.status(404).json({ error: "Certificate not found" });
  }
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.certificateId, certificateId) });
  if (!cert || cert.revokedAt) return res.status(404).json({ error: "Certificate not found" });
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, cert.orgId) });
  try {
    const html = await buildCertificateHtml(cert, org?.name ?? "");
    const pdf = await renderCertificatePdf(html);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${cert.certificateId}.pdf"`);
    return res.send(pdf);
  } catch (error) {
    req.log.error({ err: error }, "Certificate PDF failed");
    return res.status(503).json({ error: "PDF rendering is unavailable; check the Chrome install (CHROME_PATH)" });
  }
});

export default router;
