/* Participant side: certificates a signed-in user saved to their own profile. */
import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db, certificatesTable, organizationsTable, savedCertificatesTable } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";

const router = Router();

router.get("/me/certificates", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const rows = await db
    .select({
      id: certificatesTable.id,
      certificateId: certificatesTable.certificateId,
      recipientName: certificatesTable.recipientName,
      eventName: certificatesTable.eventName,
      issueDate: certificatesTable.issueDate,
      verificationUrl: certificatesTable.verificationUrl,
      revokedAt: certificatesTable.revokedAt,
      organizationName: organizationsTable.name,
      savedAt: savedCertificatesTable.createdAt,
    })
    .from(savedCertificatesTable)
    .innerJoin(certificatesTable, eq(certificatesTable.id, savedCertificatesTable.certificateId))
    .leftJoin(organizationsTable, eq(organizationsTable.id, certificatesTable.orgId))
    .where(eq(savedCertificatesTable.userId, userId))
    .orderBy(desc(savedCertificatesTable.createdAt));
  return res.json({ data: rows });
});

router.post("/me/certificates", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const certificateId = typeof req.body?.certificateId === "string" ? req.body.certificateId.trim() : "";
  if (!certificateId || certificateId.length > 200) return res.status(400).json({ error: "certificateId is required" });
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.certificateId, certificateId) });
  if (!cert || cert.revokedAt) return res.status(404).json({ error: "Certificate not found" });
  await db.insert(savedCertificatesTable).values({ userId, certificateId: cert.id }).onConflictDoNothing();
  return res.status(201).json({ ok: true, certificateId: cert.certificateId });
});

router.delete("/me/certificates/:certificateId", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const cert = await db.query.certificatesTable.findFirst({ where: eq(certificatesTable.certificateId, req.params.certificateId) });
  if (!cert) return res.status(404).json({ error: "Certificate not found" });
  await db
    .delete(savedCertificatesTable)
    .where(and(eq(savedCertificatesTable.certificateId, cert.id), eq(savedCertificatesTable.userId, userId)));
  return res.status(204).send();
});

export default router;
