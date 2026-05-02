import { Router } from "express";
import { getAuth } from "@clerk/express";
import { db } from "@workspace/db";
import { organizationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router = Router();

router.post("/organizations/setup", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });

  const { name, email } = req.body;
  if (!name || !email) return res.status(400).json({ error: "name and email required" });

  const existing = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });

  if (existing) return res.json(existing);

  const [org] = await db.insert(organizationsTable).values({
    clerkUserId: userId,
    name,
    email,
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

  const { name, email, logoUrl } = req.body;
  const [updated] = await db.update(organizationsTable)
    .set({ name, email, logoUrl })
    .where(eq(organizationsTable.id, org.id))
    .returning();

  return res.json(updated);
});

export default router;
