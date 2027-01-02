import { Router } from "express";
import { db } from "@workspace/db";
import { certificatesTable, organizationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { buildCertificateHtml } from "../lib/certificatePage";
import { renderCertificatePdf, renderCertificatePng } from "../lib/certificatePdf";
import { CERTIFICATE_HTML_CSP } from "../lib/certificateRender";
import { linkedInAddUrl } from "../lib/certificateLinks";
import { createRateLimiter } from "../lib/rateLimit";
import { buildRenderCacheKey, getCachedRender, setCachedRender } from "../lib/renderCache";

const router = Router();

const verifyLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  keyPrefix: "verify",
  message: "Too many verification requests; please wait a minute",
});

const renderLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  keyPrefix: "verify-render",
  message: "Too many certificate render requests; please try again shortly",
});

router.get("/verify/:certificateId", verifyLimiter, async (req, res) => {
  const certificateId = String(req.params.certificateId ?? "");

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

  const linkedInUrl = linkedInAddUrl(cert, org?.name ?? "");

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
router.get("/verify/:certificateId/certificate", verifyLimiter, async (req, res) => {
  const certificateId = String(req.params.certificateId ?? "");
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
  res.setHeader("Content-Security-Policy", CERTIFICATE_HTML_CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.send(html);
});

// The same certificate as a PNG image (public, rate-limited & cached).
router.get("/verify/:certificateId/certificate.png", renderLimiter, async (req, res) => {
  const certificateId = String(req.params.certificateId ?? "");
  if (!certificateId || certificateId.length < 10) return res.status(404).json({ error: "Certificate not found" });
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.certificateId, certificateId) });
  if (!cert || cert.revokedAt) return res.status(404).json({ error: "Certificate not found" });
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, cert.orgId) });
  try {
    const html = await buildCertificateHtml(cert, org?.name ?? "", { inlineAssets: true });
    const cacheKey = buildRenderCacheKey(cert.certificateId, "png", html);
    let png = getCachedRender(cacheKey);
    if (!png) {
      png = await renderCertificatePng(html);
      setCachedRender(cacheKey, png);
    }
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Disposition", `inline; filename="${cert.certificateId}.png"`);
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.send(png);
  } catch (error) {
    req.log.error({ err: error }, "Certificate PNG failed");
    return res.status(503).json({ error: "Image rendering is unavailable; check the Chrome install (CHROME_PATH)" });
  }
});

// The same certificate as a PDF (public, rate-limited & cached).
router.get("/verify/:certificateId/certificate.pdf", renderLimiter, async (req, res) => {
  const certificateId = String(req.params.certificateId ?? "");
  if (!certificateId || certificateId.length < 10) {
    return res.status(404).json({ error: "Certificate not found" });
  }
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.certificateId, certificateId) });
  if (!cert || cert.revokedAt) return res.status(404).json({ error: "Certificate not found" });
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, cert.orgId) });
  try {
    const html = await buildCertificateHtml(cert, org?.name ?? "", { inlineAssets: true });
    const cacheKey = buildRenderCacheKey(cert.certificateId, "pdf", html);
    let pdf = getCachedRender(cacheKey);
    if (!pdf) {
      pdf = await renderCertificatePdf(html);
      setCachedRender(cacheKey, pdf);
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${cert.certificateId}.pdf"`);
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.send(pdf);
  } catch (error) {
    req.log.error({ err: error }, "Certificate PDF failed");
    return res.status(503).json({ error: "PDF rendering is unavailable; check the Chrome install (CHROME_PATH)" });
  }
});

export default router;
