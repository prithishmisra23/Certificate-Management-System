import express, { Router, type IRouter, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import { Readable } from "node:stream";
import { RequestUploadUrlBody, RequestUploadUrlResponse } from "@workspace/api-zod";
import { db, organizationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { getDesignAsset, MAX_DESIGN_IMAGE_BYTES, saveDesignAsset } from "../lib/designStorage";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

router.post(
  "/storage/design-images",
  express.raw({
    type: ["image/png", "image/jpeg", "image/webp", "application/octet-stream"],
    limit: MAX_DESIGN_IMAGE_BYTES,
  }),
  async (req: Request, res: Response) => {
    const { userId } = getAuth(req);
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    const organization = await db.query.organizationsTable.findFirst({
      where: eq(organizationsTable.clerkUserId, userId),
    });
    if (!organization) return res.status(404).json({ error: "Organization not found" });

    let buffer: Buffer | null = null;
    if (Buffer.isBuffer(req.body)) {
      buffer = req.body;
    } else if (req.body && typeof req.body === "object" && typeof (req.body as { dataUrl?: unknown }).dataUrl === "string") {
      const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec((req.body as { dataUrl: string }).dataUrl);
      if (match) buffer = Buffer.from(match[1], "base64");
    }

    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ error: "Image binary body (PNG, JPEG, or WEBP up to 5 MB) is required" });
    }

    try {
      const saved = await saveDesignAsset(organization.id, buffer);
      return res.status(201).json(saved);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not store design image";
      return res.status(400).json({ error: msg });
    }
  },
);

router.get("/storage/assets/:assetKey", async (req: Request, res: Response) => {
  const assetKey = String(req.params.assetKey ?? "");
  try {
    const asset = await getDesignAsset(assetKey);
    if (!asset) return res.status(404).json({ error: "Asset not found" });
    res.setHeader("Content-Type", asset.contentType);
    res.setHeader("Content-Length", String(asset.buffer.length));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(asset.buffer);
  } catch (error) {
    req.log.error({ err: error }, "Error serving design asset");
    return res.status(500).json({ error: "Failed to serve asset" });
  }
});

router.post("/storage/uploads/request-url", async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const organization = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  if (!organization) return res.status(404).json({ error: "Organization not found" });

  const parsed = RequestUploadUrlBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Missing or invalid required fields" });
  const { name, size, contentType } = parsed.data;
  const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
  if (!name || name.length > 180 || !Number.isInteger(size) || size <= 0 || size > 10 * 1024 * 1024 || !allowedTypes.has(contentType)) {
    return res.status(400).json({ error: "Unsupported file type or file exceeds the 10 MB limit" });
  }

  try {
    const uploadURL = await objectStorageService.getObjectEntityUploadURL(contentType);
    const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);
    return res.json(RequestUploadUrlResponse.parse({ uploadURL, objectPath }));
  } catch (error) {
    req.log.error({ err: error }, "Error generating upload URL");
    return res.status(503).json({ error: "Object storage is unavailable; check GCS configuration" });
  }
});

router.get("/storage/public-objects/*filePath", async (req: Request, res: Response) => {
  try {
    const raw = req.params.filePath;
    const filePath = Array.isArray(raw) ? raw.join("/") : raw;
    const file = await objectStorageService.searchPublicObject(filePath);
    if (!file) return res.status(404).json({ error: "File not found" });
    const response = await objectStorageService.downloadObject(file);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res);
      return;
    }
    res.end();
    return;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return res.status(404).json({ error: "File not found" });
    req.log.error({ err: error }, "Error serving public object");
    return res.status(500).json({ error: "Failed to serve public object" });
  }
});

router.post("/storage/objects/claim", async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const organization = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  if (!organization) return res.status(404).json({ error: "Organization not found" });
  const objectPath = req.body?.objectPath;
  if (typeof objectPath !== "string" || !objectPath.startsWith("/objects/")) {
    return res.status(400).json({ error: "A valid objectPath is required" });
  }
  try {
    const objectFile = await objectStorageService.getObjectEntityFile(objectPath);
    const [metadata] = await objectFile.getMetadata();
    const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
    if (Number(metadata.size ?? 0) > 10 * 1024 * 1024 || !allowedTypes.has(String(metadata.contentType ?? ""))) {
      await objectFile.delete().catch(() => undefined);
      return res.status(400).json({ error: "Uploaded object failed size or content-type validation" });
    }
    const normalized = await objectStorageService.trySetObjectEntityAclPolicy(objectPath, {
      owner: userId,
      visibility: "private",
    });
    return res.status(200).json({ objectPath: normalized });
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return res.status(404).json({ error: "Uploaded object not found" });
    req.log.error({ err: error }, "Could not claim uploaded object");
    return res.status(503).json({ error: "Could not claim uploaded object" });
  }
});

router.get("/storage/objects/*path", async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const organization = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.clerkUserId, userId),
  });
  if (!organization) return res.status(404).json({ error: "Organization not found" });

  try {
    const raw = req.params.path;
    const wildcardPath = Array.isArray(raw) ? raw.join("/") : raw;
    const objectFile = await objectStorageService.getObjectEntityFile(`/objects/${wildcardPath}`);
    const allowed = await objectStorageService.canAccessObjectEntity({
      userId,
      objectFile,
    });
    if (!allowed) return res.status(403).json({ error: "Forbidden" });
    const response = await objectStorageService.downloadObject(objectFile);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res);
      return;
    }
    res.end();
    return;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return res.status(404).json({ error: "Object not found" });
    req.log.error({ err: error }, "Error serving private object");
    return res.status(500).json({ error: "Failed to serve object" });
  }
});

export default router;
