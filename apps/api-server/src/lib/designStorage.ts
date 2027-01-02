/* Free design image storage: uses Supabase Storage when configured, or falls back to PostgreSQL. */
import crypto from "node:crypto";
import { db, storedAssetsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export const MAX_DESIGN_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/+$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET ?? "certstack-assets";

export function isSupabaseStorageConfigured(): boolean {
  return !!(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

/** Detect actual image type from magic bytes (ignores untrusted Content-Type headers). */
export function detectImageMimeType(buf: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // WEBP: RIFF....WEBP
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

function extForMime(mime: "image/png" | "image/jpeg" | "image/webp"): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

async function ensureSupabaseBucket(): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/bucket/${encodeURIComponent(SUPABASE_STORAGE_BUCKET)}`, {
    headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, apikey: SUPABASE_SERVICE_ROLE_KEY },
  });
  if (res.ok) return;
  await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id: SUPABASE_STORAGE_BUCKET, name: SUPABASE_STORAGE_BUCKET, public: false }),
  });
}

async function uploadToSupabase(storagePath: string, buf: Buffer, contentType: string): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase Storage not configured");
  const uploadOnce = () =>
    fetch(`${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(SUPABASE_STORAGE_BUCKET)}/${storagePath}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": contentType,
        "x-upsert": "true",
      },
      body: new Uint8Array(buf),
    });

  let res = await uploadOnce();
  if (res.status === 404 || res.status === 400) {
    await ensureSupabaseBucket();
    res = await uploadOnce();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase upload failed (${res.status}): ${text.slice(0, 200)}`);
  }
}

async function downloadFromSupabase(storagePath: string): Promise<Buffer | null> {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  const res = await fetch(
    `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(SUPABASE_STORAGE_BUCKET)}/${storagePath}`,
    {
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
      },
    },
  );
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

export async function saveDesignAsset(orgId: number, buffer: Buffer): Promise<{
  assetKey: string;
  url: string;
  contentType: string;
  sizeBytes: number;
  storageBackend: "supabase" | "postgres";
}> {
  if (buffer.length === 0 || buffer.length > MAX_DESIGN_IMAGE_BYTES) {
    throw new Error("Design image must be between 1 byte and 5 MB");
  }
  const contentType = detectImageMimeType(buffer);
  if (!contentType) {
    throw new Error("Unsupported image file; only valid PNG, JPEG, or WEBP images are allowed");
  }

  const assetKey = `${crypto.randomUUID()}.${extForMime(contentType)}`;
  let storageBackend: "supabase" | "postgres" = "postgres";
  let storagePath: string | null = null;
  let dataBase64: string | null = null;

  if (isSupabaseStorageConfigured()) {
    storagePath = `org-${orgId}/${assetKey}`;
    await uploadToSupabase(storagePath, buffer, contentType);
    storageBackend = "supabase";
  } else {
    dataBase64 = buffer.toString("base64");
  }

  await db.insert(storedAssetsTable).values({
    assetKey,
    orgId,
    contentType,
    sizeBytes: buffer.length,
    storageBackend,
    storagePath,
    dataBase64,
  });

  return {
    assetKey,
    url: `/api/storage/assets/${assetKey}`,
    contentType,
    sizeBytes: buffer.length,
    storageBackend,
  };
}

export async function getDesignAsset(assetKey: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!/^[a-zA-Z0-9._-]+$/.test(assetKey) || assetKey.includes("..")) return null;
  const row = await db.query.storedAssetsTable.findFirst({
    where: eq(storedAssetsTable.assetKey, assetKey),
  });
  if (!row) return null;

  if (row.storageBackend === "supabase" && row.storagePath) {
    const buffer = await downloadFromSupabase(row.storagePath);
    if (!buffer) return null;
    return { buffer, contentType: row.contentType };
  }
  if (row.dataBase64) {
    return { buffer: Buffer.from(row.dataBase64, "base64"), contentType: row.contentType };
  }
  return null;
}

const ASSET_REF_REGEX = /(?:https?:\/\/[^"'\s)]+)?\/api\/storage\/assets\/([a-zA-Z0-9._-]+)/g;

/** Inline our own trusted /api/storage/assets/<key> references as data URIs for isolated Puppeteer rendering. */
export async function inlineTrustedAssets(html: string): Promise<string> {
  const matches = Array.from(html.matchAll(ASSET_REF_REGEX));
  if (matches.length === 0) return html;

  const uniqueKeys = Array.from(new Set(matches.map((m) => m[1])));
  const resolved = new Map<string, string>();
  await Promise.all(
    uniqueKeys.map(async (key) => {
      const asset = await getDesignAsset(key);
      if (asset) {
        resolved.set(key, `data:${asset.contentType};base64,${asset.buffer.toString("base64")}`);
      }
    }),
  );

  if (resolved.size === 0) return html;
  return html.replace(ASSET_REF_REGEX, (full, key: string) => resolved.get(key) ?? full);
}
