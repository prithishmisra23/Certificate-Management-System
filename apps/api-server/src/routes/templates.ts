import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db, organizationsTable, templatesTable, certificatesTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";

const router = Router();
const MAX_TEMPLATE_HTML_LENGTH = 500_000;

async function getOrgId(userId: string): Promise<number | null> {
  const org = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  return org?.id ?? null;
}

function validateTemplateInput(body: Record<string, unknown>, partial = false) {
  const values: Record<string, unknown> = {};
  if (!partial || body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) {
      return { error: "name must be between 1 and 120 characters" } as const;
    }
    values.name = body.name.trim();
  }
  if (!partial || body.templateHtml !== undefined) {
    if (typeof body.templateHtml !== "string" || !body.templateHtml.trim() || body.templateHtml.length > MAX_TEMPLATE_HTML_LENGTH) {
      return { error: "templateHtml is required and must be at most 500 KB" } as const;
    }
    values.templateHtml = body.templateHtml;
  }
  for (const key of ["description", "backgroundImageUrl", "primaryColor", "fontFamily"] as const) {
    if (body[key] === undefined) continue;
    const value = body[key];
    if (value !== null && typeof value !== "string") return { error: `${key} must be a string or null` } as const;
    if (typeof value === "string" && value.length > 2_000) return { error: `${key} is too long` } as const;
    values[key] = value;
  }
  if (partial && Object.keys(values).length === 0) return { error: "At least one editable field is required" } as const;
  return { values } as const;
}

async function getTemplateCertificateCount(templateId: number): Promise<number> {
  const [result] = await db.select({ count: sql<number>`count(*)::int` })
    .from(certificatesTable)
    .where(eq(certificatesTable.templateId, templateId));
  return result?.count ?? 0;
}

router.get("/templates", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  const templates = await db.select({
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
  const parsed = validateTemplateInput(req.body ?? {});
  if ("error" in parsed) return res.status(400).json({ error: parsed.error });

  const [template] = await db.insert(templatesTable).values({
    orgId,
    name: parsed.values.name as string,
    templateHtml: parsed.values.templateHtml as string,
    description: parsed.values.description as string | null | undefined,
    backgroundImageUrl: parsed.values.backgroundImageUrl as string | null | undefined,
    primaryColor: parsed.values.primaryColor as string | null | undefined,
    fontFamily: parsed.values.fontFamily as string | null | undefined,
  }).returning();
  return res.status(201).json({ ...template, certificateCount: 0 });
});

router.get("/templates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid template ID" });

  const [template] = await db.select({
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
    .where(and(eq(templatesTable.id, id), eq(templatesTable.orgId, orgId)))
    .groupBy(templatesTable.id);
  if (!template) return res.status(404).json({ error: "Not found" });
  return res.json(template);
});

router.put("/templates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid template ID" });
  const existing = await db.query.templatesTable.findFirst({
    where: and(eq(templatesTable.id, id), eq(templatesTable.orgId, orgId)),
  });
  if (!existing) return res.status(404).json({ error: "Not found" });

  const parsed = validateTemplateInput(req.body ?? {}, true);
  if ("error" in parsed) return res.status(400).json({ error: parsed.error });
  const [updated] = await db.update(templatesTable)
    .set(parsed.values as Partial<typeof templatesTable.$inferInsert>)
    .where(and(eq(templatesTable.id, id), eq(templatesTable.orgId, orgId)))
    .returning();
  const certificateCount = await getTemplateCertificateCount(id);
  return res.json({ ...updated, certificateCount });
});

router.delete("/templates/:id", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid template ID" });
  const existing = await db.query.templatesTable.findFirst({
    where: and(eq(templatesTable.id, id), eq(templatesTable.orgId, orgId)),
  });
  if (!existing) return res.status(404).json({ error: "Not found" });
  await db.delete(templatesTable).where(and(eq(templatesTable.id, id), eq(templatesTable.orgId, orgId)));
  return res.status(204).send();
});

export default router;
