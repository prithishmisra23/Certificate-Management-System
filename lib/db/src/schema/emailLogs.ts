import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { certificatesTable } from "./certificates";

export const emailLogsTable = pgTable("email_logs", {
  id: serial("id").primaryKey(),
  certificateId: integer("certificate_id").notNull().references(() => certificatesTable.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  status: text("status", { enum: ["sent", "failed"] }).notNull(),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
});

export const insertEmailLogSchema = createInsertSchema(emailLogsTable).omit({ id: true, sentAt: true });
export type InsertEmailLog = z.infer<typeof insertEmailLogSchema>;
export type EmailLog = typeof emailLogsTable.$inferSelect;
