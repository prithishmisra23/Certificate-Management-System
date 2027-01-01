import { pgTable, serial, integer, text, timestamp, jsonb } from "drizzle-orm/pg-core";
import { organizationsTable } from "./organizations";

export const exportJobsTable = pgTable("export_jobs", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => organizationsTable.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["pending", "processing", "done", "failed"] }).default("pending").notNull(),
  total: integer("total").default(0).notNull(),
  done: integer("done").default(0).notNull(),
  error: text("error"),
  filters: jsonb("filters"),
  fileName: text("file_name"),
  sizeBytes: integer("size_bytes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
});

export type ExportJob = typeof exportJobsTable.$inferSelect;
