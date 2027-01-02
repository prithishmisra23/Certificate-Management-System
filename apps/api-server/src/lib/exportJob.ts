/* Background job: render every certificate to PDF and zip them on disk.
   Used when there are more than 200 certificates to export. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import archiver from "archiver";
import { and, desc, eq, ilike, inArray, isNull } from "drizzle-orm";
import { db, certificatesTable, exportJobsTable, organizationsTable } from "@workspace/db";
import { buildCertificateHtml } from "./certificatePage";
import { renderCertificatePdf, renderCertificatePng } from "./certificatePdf";

export interface ExportFilters {
  search?: string;
  templateId?: number;
  ids?: number[];
  format?: "pdf" | "png";
}

export const MAX_EXPORT = 20_000;

export function exportDir(): string {
  const dir = process.env.EXPORT_DIR ?? path.join(os.tmpdir(), "certstack-exports");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function exportFilePath(jobId: number): string {
  return path.join(exportDir(), `export-${jobId}.zip`);
}

function fileSlug(name: string): string {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "certificate";
}

/** Runs in the background (not awaited by the request). Updates the job row as it goes. */
export async function runExportJob(jobId: number, orgId: number, filters: ExportFilters): Promise<void> {
  const filePath = exportFilePath(jobId);
  try {
    await db.update(exportJobsTable).set({ status: "processing" }).where(eq(exportJobsTable.id, jobId));

    let where = eq(certificatesTable.orgId, orgId);
    if (filters.search) where = and(where, ilike(certificatesTable.recipientName, `%${filters.search}%`)) as typeof where;
    if (filters.templateId) where = and(where, eq(certificatesTable.templateId, filters.templateId)) as typeof where;
    if (filters.ids && filters.ids.length) where = and(where, inArray(certificatesTable.id, filters.ids)) as typeof where;
    where = and(where, isNull(certificatesTable.revokedAt)) as typeof where;

    const certs = await db.query.certificatesTable.findMany({
      where,
      orderBy: [desc(certificatesTable.createdAt)],
      limit: MAX_EXPORT,
    });
    const org = await db.query.organizationsTable.findFirst({ where: eq(organizationsTable.id, orgId) });

    await db.update(exportJobsTable).set({ total: certs.length }).where(eq(exportJobsTable.id, jobId));

    if (certs.length === 0) {
      await db.update(exportJobsTable)
        .set({ status: "failed", error: "No certificates to export", finishedAt: new Date() })
        .where(eq(exportJobsTable.id, jobId));
      return;
    }

    const output = fs.createWriteStream(filePath);
    const archive = archiver("zip", { zlib: { level: 6 } });
    archive.pipe(output);

    const format = filters.format === "png" ? "png" : "pdf";
    let done = 0;
    for (const cert of certs) {
      const html = await buildCertificateHtml(cert, org?.name ?? "", { inlineAssets: true });
      const file = format === "png" ? await renderCertificatePng(html) : await renderCertificatePdf(html);
      archive.append(file, { name: `${fileSlug(cert.recipientName)}-${cert.certificateId}.${format}` });
      done++;
      if (done % 5 === 0) {
        await db.update(exportJobsTable).set({ done }).where(eq(exportJobsTable.id, jobId));
      }
    }

    await archive.finalize();
    await new Promise<void>((resolve, reject) => {
      output.on("close", () => resolve());
      output.on("error", (err) => reject(err));
      archive.on("error", (err) => reject(err));
    });

    const sizeBytes = fs.statSync(filePath).size;
    await db.update(exportJobsTable)
      .set({ status: "done", done, sizeBytes, fileName: `certificates-${jobId}.zip`, finishedAt: new Date() })
      .where(eq(exportJobsTable.id, jobId));
  } catch (error) {
    await db.update(exportJobsTable)
      .set({
        status: "failed",
        error: String((error as Error)?.message ?? error).slice(0, 300),
        finishedAt: new Date(),
      })
      .where(eq(exportJobsTable.id, jobId))
      .catch(() => undefined);
  }
}
