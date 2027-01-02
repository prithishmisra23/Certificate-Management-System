import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db, organizationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function defaultDailyEmailQuota(): number {
  const parsed = Number.parseInt(process.env.DEFAULT_DAILY_EMAIL_QUOTA ?? "100", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 100;
}

function validateProfile(body: Record<string, unknown>, partial = false) {
  const values: Record<string, unknown> = {};
  if (!partial || body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 160) {
      return { error: "name must be between 1 and 160 characters" } as const;
    }
    values.name = body.name.trim();
  }
  if (!partial || body.email !== undefined) {
    if (typeof body.email !== "string" || !emailPattern.test(body.email.trim()) || body.email.trim().length > 254) {
      return { error: "A valid email address is required" } as const;
    }
    values.email = body.email.trim().toLowerCase();
  }
  if (body.logoUrl !== undefined) {
    if (body.logoUrl === null || body.logoUrl === "") {
      values.logoUrl = null;
    } else if (typeof body.logoUrl !== "string" || body.logoUrl.length > 2_048) {
      return { error: "logoUrl must be a valid HTTPS URL or null" } as const;
    } else {
      try {
        const url = new URL(body.logoUrl);
        if (url.protocol !== "https:") throw new Error("Invalid protocol");
        values.logoUrl = url.toString();
      } catch {
        return { error: "logoUrl must be a valid HTTPS URL or null" } as const;
      }
    }
  }
  if (partial && Object.keys(values).length === 0) return { error: "At least one profile field is required" } as const;
  return { values } as const;
}

router.post("/organizations/setup", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const parsed = validateProfile(req.body ?? {});
  if ("error" in parsed) return res.status(400).json({ error: parsed.error });

  const existing = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  if (existing) return res.json(existing);

  const [org] = await db.insert(organizationsTable).values({
    clerkUserId: userId,
    name: parsed.values.name as string,
    email: parsed.values.email as string,
    dailyEmailQuota: defaultDailyEmailQuota(),
  }).returning();
  return res.json(org);
});

router.get("/organizations/me", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const org = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  if (!org) return res.status(404).json({ error: "Organization not found" });
  return res.json(org);
});

router.put("/organizations/me", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const org = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  if (!org) return res.status(404).json({ error: "Organization not found" });

  const parsed = validateProfile(req.body ?? {}, true);
  if ("error" in parsed) return res.status(400).json({ error: parsed.error });
  const [updated] = await db.update(organizationsTable)
    .set(parsed.values as Partial<typeof organizationsTable.$inferInsert>)
    .where(eq(organizationsTable.id, org.id))
    .returning();
  return res.json(updated);
});

export default router;
