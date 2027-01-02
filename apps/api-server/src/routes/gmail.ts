/* Connect an organization's Gmail account (OAuth 2.0) and use it to send certificates. */
import { Router } from "express";
import { getAuth } from "@clerk/express";
import crypto from "node:crypto";
import { db, emailAccountsTable, organizationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { gmailAuthUrl, exchangeGmailCode } from "../lib/gmailSend";

const router = Router();

// state -> { orgId, expiresAt }. One API instance keeps this in memory.
const pendingStates = new Map<string, { orgId: number; expiresAt: number }>();

async function getOrgId(userId: string): Promise<number | null> {
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.clerkUserId, userId) });
  return org?.id ?? null;
}

function settingsRedirect(query: string): string {
  const base = process.env.APP_URL ?? process.env.PUBLIC_APP_URL ?? "http://localhost:5173";
  return new URL(`/settings?${query}`, base).toString();
}

// Step 1: the web app asks for the Google consent URL.
router.get("/oauth/gmail/start", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  try {
    const state = crypto.randomBytes(24).toString("hex");
    pendingStates.set(state, { orgId, expiresAt: Date.now() + 10 * 60 * 1000 });
    // clear old states
    for (const [key, value] of pendingStates) if (value.expiresAt < Date.now()) pendingStates.delete(key);
    return res.json({ url: gmailAuthUrl(state) });
  } catch (error) {
    req.log.error({ err: error }, "Gmail start failed");
    return res.status(503).json({ error: (error as Error).message || "Gmail is not configured" });
  }
});

// Step 2: Google redirects the browser here with ?code&state.
router.get("/oauth/gmail/callback", async (req, res) => {
  const { code, state, error } = req.query as Record<string, string | undefined>;
  if (error) return res.redirect(settingsRedirect("gmail=error"));
  if (!code || !state) return res.redirect(settingsRedirect("gmail=error"));

  const entry = pendingStates.get(state);
  pendingStates.delete(state);
  if (!entry || entry.expiresAt < Date.now()) return res.redirect(settingsRedirect("gmail=error"));

  try {
    const { email, refreshToken } = await exchangeGmailCode(code);
    const existing = await db.query.emailAccountsTable.findFirst({
      where: eq(emailAccountsTable.orgId, entry.orgId),
    });
    if (existing) {
      await db.update(emailAccountsTable)
        .set({ email, refreshToken, updatedAt: new Date() })
        .where(eq(emailAccountsTable.id, existing.id));
    } else {
      await db.insert(emailAccountsTable).values({ orgId: entry.orgId, provider: "gmail", email, refreshToken });
    }
    return res.redirect(settingsRedirect("gmail=connected"));
  } catch (err) {
    req.log.error({ err }, "Gmail callback failed");
    return res.redirect(settingsRedirect("gmail=error"));
  }
});

// Is a Gmail account connected for this organization?
router.get("/oauth/gmail/status", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  const account = await db.query.emailAccountsTable.findFirst({ where: eq(emailAccountsTable.orgId, orgId) });
  return res.json({
    connected: !!account,
    email: account?.email ?? null,
    provider: account?.provider ?? null,
    configured: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI),
  });
});

router.post("/oauth/gmail/disconnect", async (req, res) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });
  await db.delete(emailAccountsTable).where(eq(emailAccountsTable.orgId, orgId));
  return res.json({ ok: true });
});

export default router;
