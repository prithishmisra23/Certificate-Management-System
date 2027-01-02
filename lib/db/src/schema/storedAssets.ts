import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { organizationsTable } from "./organizations";

// Stored uploaded design images (backed by Supabase Storage or inline PostgreSQL fallback).
export const storedAssetsTable = pgTable("stored_assets", {
  id: serial("id").primaryKey(),
  assetKey: text("asset_key").notNull().unique(),
  orgId: integer("org_id").notNull().references(() => organizationsTable.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storageBackend: text("storage_backend", { enum: ["supabase", "postgres"] }).notNull(),
  storagePath: text("storage_path"),
  dataBase64: text("data_base64"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type StoredAsset = typeof storedAssetsTable.$inferSelect;
