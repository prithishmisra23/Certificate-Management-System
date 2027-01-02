/* Connect an organization's Gmail account (OAuth 2.0) and use it to send certificates. */
import { Router, type Request } from "express";
import { getAuth } from "@clerk/express";
import crypto from "node:crypto";
import { db, emailAccountsTable, organizationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { gmailAuthUrl, exchangeGmailCode, isGmailOAuthEnabled } from "../lib/gmailSend";
import { encryptSecret, signPayload, verifySignedPayload } from "../lib/tokenCrypto";

const router = Router();
const OAUTH_COOKIE_NAME = "certstack_gmail_oauth";
const STATE_TTL_MS = 10 * 60 * 1000;

// state -> { orgId, userId, expiresAt }. Prevents replay even before cookie expiry.
const pendingStates = new Map<string, { orgId: number; userId: string; expiresAt: number }>();

async function getOrgId(userId: string): Promise<number | null> {
  const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.clerkUserId, userId) });
  return org?.id ?? null;
}

function settingsRedirect(query: string): string {
  const base = process.env.APP_URL ?? process.env.PUBLIC_APP_URL ?? "http://localhost:5173";
  return new URL(`/settings?${query}`, base).toString();
}

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isSecureCookie(req: Request): boolean {
  if (req.secure || req.headers["x-forwarded-proto"] === "https") return true;
  const redirect = process.env.GOOGLE_REDIRECT_URI ?? "";
  return redirect.startsWith("https://");
}

// Step 1: the web app asks for the Google consent URL.
router.get("/oauth/gmail/start", async (req, res) => {
  if (!isGmailOAuthEnabled()) {
    return res.status(503).json({
      error: "Gmail OAuth is disabled. Set ENABLE_GMAIL_OAUTH=true, GMAIL_TOKEN_ENCRYPTION_KEY, and Google OAuth env vars to enable it.",
    });
  }

  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const orgId = await getOrgId(userId);
  if (!orgId) return res.status(404).json({ error: "Organization not found" });

  try {
    const now = Date.now();
    for (const [key, value] of pendingStates) if (value.expiresAt < now) pendingStates.delete(key);

    const state = crypto.randomBytes(24).toString("hex");
    const expiresAt = now + STATE_TTL_MS;
    pendingStates.set(state, { orgId, userId, expiresAt });

    const signedCookie = signPayload({ state, orgId, userId, expiresAt });
    res.cookie(OAUTH_COOKIE_NAME, signedCookie, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureCookie(req),
      path: "/api/oauth/gmail",
      maxAge: STATE_TTL_MS,
    });

    return res.json({ url: gmailAuthUrl(state) });
  } catch (error) {
    req.log.error({ err: error }, "Gmail start failed");
    return res.status(503).json({ error: (error as Error).message || "Gmail is not configured" });
  }
});

// Step 2: Google redirects the browser here with ?code&state.
router.get("/oauth/gmail/callback", async (req, res) => {
  const clearBindingCookie = () =>
    res.clearCookie(OAUTH_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureCookie(req),
      path: "/api/oauth/gmail",
    });

  if (!isGmailOAuthEnabled()) {
    clearBindingCookie();
    return res.redirect(settingsRedirect("gmail=disabled"));
  }

  const { code, state, error } = req.query as Record<string, string | undefined>;
  if (error || !code || !state) {
    clearBindingCookie();
    return res.redirect(settingsRedirect("gmail=error"));
  }

  const entry = pendingStates.get(state);
  pendingStates.delete(state);

  const cookieVal = readCookie(req, OAUTH_COOKIE_NAME);
  clearBindingCookie();

  const cookiePayload = cookieVal
    ? verifySignedPayload<{ state: string; orgId: number; userId: string; expiresAt: number }>(cookieVal)
    : null;

  const now = Date.now();
  if (
    !entry ||
    entry.expiresAt < now ||
    !cookiePayload ||
    cookiePayload.expiresAt < now ||
    cookiePayload.state !== state ||
    cookiePayload.orgId !== entry.orgId ||
    cookiePayload.userId !== entry.userId
  ) {
    return res.redirect(settingsRedirect("gmail=error"));
  }

  try {
    const { email, refreshToken } = await exchangeGmailCode(code);
    const encryptedToken = encryptSecret(refreshToken);

    const existing = await db.query.emailAccountsTable.findFirst({
      where: eq(emailAccountsTable.orgId, entry.orgId),
    });
    if (existing) {
      await db.update(emailAccountsTable)
        .set({ email, refreshToken: encryptedToken, updatedAt: new Date() })
        .where(eq(emailAccountsTable.id, existing.id));
    } else {
      await db.insert(emailAccountsTable).values({
        orgId: entry.orgId,
        provider: "gmail",
        email,
        refreshToken: encryptedToken,
      });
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

  const enabled = isGmailOAuthEnabled();
  const account = enabled
    ? await db.query.emailAccountsTable.findFirst({ where: eq(emailAccountsTable.orgId, orgId) })
    : null;

  return res.json({
    enabled,
    connected: !!account,
    email: account?.email ?? null,
    provider: account?.provider ?? null,
    configured: enabled,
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
