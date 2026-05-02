import { Router } from "express";
import { db } from "@workspace/db";
import { certificatesTable, organizationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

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

  if (!cert) {
    return res.status(404).json({ error: "Certificate not found" });
  }

  const org = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.id, cert.orgId),
  });

  const eventEncoded = encodeURIComponent(cert.eventName);
  const orgEncoded = encodeURIComponent(org?.name ?? "");
  const dateEncoded = encodeURIComponent(cert.issueDate);
  const linkedInUrl = `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${eventEncoded}&organizationName=${orgEncoded}&issueYear=${new Date(cert.issueDate).getFullYear()}&issueMonth=${new Date(cert.issueDate).getMonth() + 1}&certUrl=${encodeURIComponent(cert.verificationUrl)}&certId=${encodeURIComponent(cert.certificateId)}`;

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

export default router;
