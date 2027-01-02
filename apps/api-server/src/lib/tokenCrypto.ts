/* Authenticated encryption (AES-256-GCM) and HMAC signing for OAuth state & stored tokens. */
import crypto from "node:crypto";

const ENC_PREFIX = "enc:v1:";

function getKeyMaterial(): string | null {
  const raw = process.env.GMAIL_TOKEN_ENCRYPTION_KEY ?? process.env.TOKEN_ENCRYPTION_KEY;
  return raw && raw.trim().length >= 16 ? raw.trim() : null;
}

export function hasTokenEncryptionKey(): boolean {
  return getKeyMaterial() !== null;
}

function deriveAesKey(): Buffer {
  const secret = getKeyMaterial();
  if (!secret) throw new Error("GMAIL_TOKEN_ENCRYPTION_KEY (or TOKEN_ENCRYPTION_KEY) must be set and at least 16 characters");
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export function encryptSecret(plaintext: string): string {
  const key = deriveAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(stored: string): string {
  if (!stored.startsWith(ENC_PREFIX)) {
    throw new Error("Stored OAuth token is not encrypted; disconnect and reconnect Gmail");
  }
  const key = deriveAesKey();
  const parts = stored.slice(ENC_PREFIX.length).split(".");
  if (parts.length !== 3) throw new Error("Invalid encrypted token format");
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function signPayload(payload: object): string {
  const key = deriveAesKey();
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySignedPayload<T>(token: string): T | null {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  try {
    const key = deriveAesKey();
    const expected = crypto.createHmac("sha256", key).update(body).digest("base64url");
    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}
