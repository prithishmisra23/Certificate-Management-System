import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db } from "@workspace/db";
import { organizationsTable, templatesTable, certificatesTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

const router = Router();

async function getOrgId(userId: string): Promise<number | null> {
  const org = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  return org?.id ?? null;
}

router.get("/templates", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const templates = await db
    .select({
      id: templatesTable.id,
      orgId: templatesTable.orgId,
      name: templatesTable.name,
      description: templatesTable.description,
      templateHtml: templatesTable.templateHtml,
      backgroundImageUrl: templatesTable.backgroundImageUrl,
      primaryColor: templatesTable.primaryColor,
      fontFamily: templatesTable.fontFamily,
      createdAt: templatesTable.createdAt,
      certificateCount: sql<number>`count(${certificatesTable.id})::int`,
    })
    .from(templatesTable)
    .leftJoin(certificatesTable, eq(certificatesTable.templateId, templatesTable.id))
    .where(eq(templatesTable.orgId, orgId))
    .groupBy(templatesTable.id);

  return res.json(templates);
});

router.post("/templates", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const { name, description, templateHtml, backgroundImageUrl, primaryColor, fontFamily } = req.body;
  if (!name || !templateHtml) return res.status(400).json({ error: "name and templateHtml required" });

  const [template] = await db.insert(templatesTable).values({
    orgId,
    name,
    description,
    templateHtml,
    backgroundImageUrl,
    primaryColor,
    fontFamily,
  }).returning();

  return res.status(201).json({ ...template, certificateCount: 0 });
});

router.get("/templates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const id = parseInt(req.params.id);
  const [template] = await db
    .select({
      id: templatesTable.id,
      orgId: templatesTable.orgId,
      name: templatesTable.name,
      description: templatesTable.description,
      templateHtml: templatesTable.templateHtml,
      backgroundImageUrl: templatesTable.backgroundImageUrl,
      primaryColor: templatesTable.primaryColor,
      fontFamily: templatesTable.fontFamily,
      createdAt: templatesTable.createdAt,
      certificateCount: sql<number>`count(${certificatesTable.id})::int`,
    })
    .from(templatesTable)
    .leftJoin(certificatesTable, eq(certificatesTable.templateId, templatesTable.id))
    .where(eq(templatesTable.id, id))
    .groupBy(templatesTable.id);

  if (!template || template.orgId !== orgId) return res.status(404).json({ error: "Not found" });
  return res.json(template);
});

router.put("/templates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const id = parseInt(req.params.id);
  const existing = await db.query.templatesTable.findFirst({ where: eq(templatesTable.id, id) });
  if (!existing || existing.orgId !== orgId) return res.status(404).json({ error: "Not found" });

  const { name, description, templateHtml, backgroundImageUrl, primaryColor, fontFamily } = req.body;
  const [updated] = await db.update(templatesTable)
    .set({ name, description, templateHtml, backgroundImageUrl, primaryColor, fontFamily })
    .where(eq(templatesTable.id, id))
    .returning();

  const [count] = await db.select({ certificateCount: sql<number>`count(*)::int` })
    .from(certificatesTable)
    .where(eq(certificatesTable.templateId, id));
  return res.json({ ...updated, certificateCount: count.certificateCount });
});

router.delete("/templates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const id = parseInt(req.params.id);
  const existing = await db.query.templatesTable.findFirst({ where: eq(templatesTable.id, id) });
  if (!existing || existing.orgId !== orgId) return res.status(404).json({ error: "Not found" });

  await db.delete(templatesTable).where(eq(templatesTable.id, id));
  return res.status(204).send();
});

export default router;
