import { pgTable, serial, text, integer, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { certificatesTable } from "./certificates";

// A participant's own list: certificates they saved to their profile.
export const savedCertificatesTable = pgTable(
  "saved_certificates",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(), // Clerk user id of the participant
    certificateId: integer("certificate_id").notNull().references(() => certificatesTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    uniq: uniqueIndex("saved_certificates_user_cert_idx").on(t.userId, t.certificateId),
  }),
);

export type SavedCertificate = typeof savedCertificatesTable.$inferSelect;
