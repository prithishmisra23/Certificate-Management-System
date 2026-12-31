import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db } from "@workspace/db";
import { organizationsTable, certificatesTable, templatesTable } from "@workspace/db";
import { eq, desc, sql, and, isNull } from "drizzle-orm";

const router = Router();

async function getOrg(userId: string) {
  return db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
}

router.get("/analytics/dashboard", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const org = await getOrg(userId);
  if (!org) return res.status(404).json({ error: "Organization not found" });

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const [totals] = await db
    .select({
      totalCertificates: sql<number>`count(*)::int`,
      emailsSent: sql<number>`count(*) filter (where ${certificatesTable.emailStatus} = 'sent')::int`,
      emailsPending: sql<number>`count(*) filter (where ${certificatesTable.emailStatus} = 'pending')::int`,
      emailsFailed: sql<number>`count(*) filter (where ${certificatesTable.emailStatus} = 'failed')::int`,
      certificatesThisMonth: sql<number>`count(*) filter (where ${certificatesTable.createdAt} >= ${startOfMonth.toISOString()})::int`,
    })
    .from(certificatesTable)
    .where(and(eq(certificatesTable.orgId, org.id), isNull(certificatesTable.revokedAt)));

  const [templateCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(templatesTable)
    .where(and(eq(templatesTable.orgId, org.id), isNull(certificatesTable.revokedAt)));

  const topEvents = await db
    .select({
      eventName: certificatesTable.eventName,
      count: sql<number>`count(*)::int`,
    })
    .from(certificatesTable)
    .where(eq(certificatesTable.orgId, org.id))
    .groupBy(certificatesTable.eventName)
    .orderBy(desc(sql`count(*)`))
    .limit(5);

  return res.json({
    totalCertificates: totals.totalCertificates,
    totalTemplates: templateCount.count,
    emailsSent: totals.emailsSent,
    emailsPending: totals.emailsPending,
    emailsFailed: totals.emailsFailed,
    certificatesThisMonth: totals.certificatesThisMonth,
    topEvents,
  });
});

router.get("/analytics/recent-activity", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const org = await getOrg(userId);
  if (!org) return res.status(404).json({ error: "Organization not found" });

  const limit = Math.min(parseInt(String(req.query.limit ?? "10")), 50);

  const certs = await db.query.certificatesTable.findMany({
    where: and(eq(certificatesTable.orgId, org.id), isNull(certificatesTable.revokedAt)),
    orderBy: [desc(certificatesTable.createdAt)],
    limit,
  });

  const activity = certs.map((c) => ({
    id: c.id,
    type: c.emailStatus === "sent" ? "email_sent" : c.emailStatus === "failed" ? "email_failed" : "certificate_created",
    recipientName: c.recipientName,
    eventName: c.eventName,
    certificateId: c.certificateId,
    createdAt: c.createdAt,
  }));

  return res.json(activity);
});

router.get("/analytics/email-stats", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const org = await getOrg(userId);
  if (!org) return res.status(404).json({ error: "Organization not found" });

  const stats = await db
    .select({
      templateId: templatesTable.id,
      templateName: templatesTable.name,
      totalCertificates: sql<number>`count(${certificatesTable.id})::int`,
      emailsSent: sql<number>`count(*) filter (where ${certificatesTable.emailStatus} = 'sent')::int`,
      emailsPending: sql<number>`count(*) filter (where ${certificatesTable.emailStatus} = 'pending')::int`,
      emailsFailed: sql<number>`count(*) filter (where ${certificatesTable.emailStatus} = 'failed')::int`,
    })
    .from(templatesTable)
    .leftJoin(certificatesTable, eq(certificatesTable.templateId, templatesTable.id))
    .where(eq(templatesTable.orgId, org.id))
    .groupBy(templatesTable.id, templatesTable.name);

  return res.json(stats);
});

export default router;
