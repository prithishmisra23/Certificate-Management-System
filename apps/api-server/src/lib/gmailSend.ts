/* Send email through a connected Gmail account (OAuth 2.0, gmail.send scope). */
import { decryptSecret, hasTokenEncryptionKey } from "./tokenCrypto";

export interface GmailAccount {
  email: string;
  refreshToken: string;
}

export function isGmailOAuthEnabled(): boolean {
  return (
    process.env.ENABLE_GMAIL_OAUTH === "true" &&
    hasTokenEncryptionKey() &&
    !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI)
  );
}

export function gmailConfig(): { clientId: string; clientSecret: string; redirectUri: string } {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI are required");
  }
  return { clientId, clientSecret, redirectUri };
}

export function gmailAuthUrl(state: string): string {
  const { clientId, redirectUri } = gmailConfig();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/gmail.send openid email",
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGmailCode(code: string): Promise<{ email: string; refreshToken: string }> {
  const { clientId, clientSecret, redirectUri } = gmailConfig();
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }).toString(),
  });
  const tokens = (await tokenRes.json()) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
  if (!tokenRes.ok || !tokens.access_token) {
    throw new Error(`Google token exchange failed: ${tokens.error_description || tokens.error || tokenRes.status}`);
  }
  if (!tokens.refresh_token) throw new Error("Google did not return a refresh token — revoke the app's access and connect again");

  const infoRes = await fetch("https://oauth2.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const info = (await infoRes.json()) as { email?: string };
  if (!info.email) throw new Error("Could not read the Gmail address");

  return { email: info.email, refreshToken: tokens.refresh_token };
}

async function accessTokenFor(account: GmailAccount): Promise<string> {
  const { clientId, clientSecret } = gmailConfig();
  const refreshToken = decryptSecret(account.refreshToken);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });
  const data = (await res.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(`Gmail token refresh failed: ${data.error_description || data.error || res.status}`);
  }
  return data.access_token;
}

function rawMessage(from: string, to: string, subject: string, html: string): string {
  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`;
  const body = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/html; charset="UTF-8"',
    "",
    html,
  ].join("\r\n");
  return Buffer.from(body, "utf8").toString("base64url");
}

/** Send one HTML email from the connected Gmail account. */
export async function sendViaGmail(account: GmailAccount, msg: { to: string; subject: string; html: string }): Promise<void> {
  const token = await accessTokenFor(account);
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: rawMessage(account.email, msg.to, msg.subject, msg.html) }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Gmail send failed (${res.status}): ${text.slice(0, 200)}`);
  }
}
