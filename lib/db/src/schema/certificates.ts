import { pgTable, serial, integer, text, timestamp, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { organizationsTable } from "./organizations";
import { templatesTable } from "./templates";

export const certificatesTable = pgTable("certificates", {
  id: serial("id").primaryKey(),
  certificateId: text("certificate_id").notNull().unique(),
  orgId: integer("org_id").notNull().references(() => organizationsTable.id, { onDelete: "cascade" }),
  templateId: integer("template_id").references(() => templatesTable.id, { onDelete: "set null" }),
  templateHtmlSnapshot: text("template_html_snapshot"),
  recipientName: text("recipient_name").notNull(),
  recipientEmail: text("recipient_email").notNull(),
  eventName: text("event_name").notNull(),
  issueDate: date("issue_date").notNull(),
  fileUrl: text("file_url"),
  verificationUrl: text("verification_url").notNull(),
  emailStatus: text("email_status", { enum: ["pending", "sent", "failed"] }).default("pending").notNull(),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCertificateSchema = createInsertSchema(certificatesTable).omit({ id: true, createdAt: true });
export type InsertCertificate = z.infer<typeof insertCertificateSchema>;
export type Certificate = typeof certificatesTable.$inferSelect;
