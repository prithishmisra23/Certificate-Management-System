/* Bounded in-memory LRU cache for rendered certificate PDFs and PNGs. */
import crypto from "node:crypto";

interface CacheEntry {
  buffer: Buffer;
  sizeBytes: number;
}

const MAX_ENTRIES = 60;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024; // 32 MB cap for free-tier containers

const cache = new Map<string, CacheEntry>();
let totalBytes = 0;

export function buildRenderCacheKey(certificateId: string, format: "pdf" | "png", html: string): string {
  const htmlHash = crypto.createHash("sha256").update(html).digest("hex").slice(0, 16);
  return `${certificateId}:${format}:${htmlHash}`;
}

export function getCachedRender(key: string): Buffer | null {
  const entry = cache.get(key);
  if (!entry) return null;
  // Refresh LRU recency
  cache.delete(key);
  cache.set(key, entry);
  return entry.buffer;
}

export function setCachedRender(key: string, buffer: Buffer): void {
  if (buffer.length > MAX_TOTAL_BYTES / 2) return;
  const existing = cache.get(key);
  if (existing) {
    totalBytes -= existing.sizeBytes;
    cache.delete(key);
  }
  while (cache.size >= MAX_ENTRIES || totalBytes + buffer.length > MAX_TOTAL_BYTES) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldest = cache.get(oldestKey);
    if (oldest) totalBytes -= oldest.sizeBytes;
    cache.delete(oldestKey);
  }
  cache.set(key, { buffer, sizeBytes: buffer.length });
  totalBytes += buffer.length;
}
