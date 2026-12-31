import { Storage, File } from "@google-cloud/storage";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import {
  ObjectAclPolicy,
  ObjectPermission,
  canAccessObject,
  getObjectAclPolicy,
  setObjectAclPolicy,
} from "./objectAcl";

const storage = new Storage();
const bucketName = process.env.GCS_BUCKET_NAME;
const privatePrefix = (process.env.GCS_PRIVATE_PREFIX ?? "private").replace(/^\/+|\/+$/g, "");
const publicPrefixes = (process.env.GCS_PUBLIC_PREFIXES ?? "public")
  .split(",").map((value) => value.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean);

function getBucket() {
  if (!bucketName) throw new Error("GCS_BUCKET_NAME is required for object storage");
  return storage.bucket(bucketName);
}

export class ObjectNotFoundError extends Error {
  constructor() {
    super("Object not found");
    this.name = "ObjectNotFoundError";
    Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
  }
}

export class ObjectStorageService {
  getPublicObjectSearchPaths(): string[] {
    return publicPrefixes;
  }

  getPrivateObjectDir(): string {
    if (!privatePrefix) throw new Error("GCS_PRIVATE_PREFIX must not be empty");
    return privatePrefix;
  }

  async searchPublicObject(filePath: string): Promise<File | null> {
    const safePath = sanitizeObjectPath(filePath);
    for (const prefix of this.getPublicObjectSearchPaths()) {
      const file = getBucket().file(`${prefix}/${safePath}`);
      const [exists] = await file.exists();
      if (exists) return file;
    }
    return null;
  }

  async downloadObject(file: File, cacheTtlSec = 3600): Promise<Response> {
    const [metadata] = await file.getMetadata();
    const aclPolicy = await getObjectAclPolicy(file);
    const isPublic = aclPolicy?.visibility === "public";
    const nodeStream = file.createReadStream();
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;
    const headers: Record<string, string> = {
      "Content-Type": (metadata.contentType as string) || "application/octet-stream",
      "Cache-Control": `${isPublic ? "public" : "private"}, max-age=${cacheTtlSec}`,
      "X-Content-Type-Options": "nosniff",
    };
    if (metadata.size) headers["Content-Length"] = String(metadata.size);
    return new Response(webStream, { headers });
  }

  async getObjectEntityUploadURL(contentType = "application/octet-stream"): Promise<string> {
    const objectName = `${this.getPrivateObjectDir()}/uploads/${randomUUID()}`;
    const [url] = await getBucket().file(objectName).getSignedUrl({
      version: "v4",
      action: "write",
      expires: Date.now() + 15 * 60 * 1000,
      contentType,
    });
    return url;
  }

  async getObjectEntityFile(objectPath: string): Promise<File> {
    if (!objectPath.startsWith("/objects/")) throw new ObjectNotFoundError();
    const entityId = sanitizeObjectPath(objectPath.slice("/objects/".length));
    if (!entityId) throw new ObjectNotFoundError();
    const file = getBucket().file(`${this.getPrivateObjectDir()}/${entityId}`);
    const [exists] = await file.exists();
    if (!exists) throw new ObjectNotFoundError();
    return file;
  }

  normalizeObjectEntityPath(rawPath: string): string {
    if (!rawPath.startsWith("https://storage.googleapis.com/")) return rawPath;
    const url = new URL(rawPath);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.shift() !== bucketName) return rawPath;
    const objectName = parts.join("/");
    const prefix = `${this.getPrivateObjectDir()}/`;
    if (!objectName.startsWith(prefix)) return rawPath;
    return `/objects/${objectName.slice(prefix.length)}`;
  }

  async trySetObjectEntityAclPolicy(rawPath: string, aclPolicy: ObjectAclPolicy): Promise<string> {
    const normalizedPath = this.normalizeObjectEntityPath(rawPath);
    if (!normalizedPath.startsWith("/objects/")) return normalizedPath;
    const objectFile = await this.getObjectEntityFile(normalizedPath);
    await setObjectAclPolicy(objectFile, aclPolicy);
    return normalizedPath;
  }

  async canAccessObjectEntity({ userId, objectFile, requestedPermission }: {
    userId?: string;
    objectFile: File;
    requestedPermission?: ObjectPermission;
  }): Promise<boolean> {
    return canAccessObject({
      userId,
      objectFile,
      requestedPermission: requestedPermission ?? ObjectPermission.READ,
    });
  }
}

function sanitizeObjectPath(value: string): string {
  const normalized = value.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new ObjectNotFoundError();
  }
  return normalized;
}
