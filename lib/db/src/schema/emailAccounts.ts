import { pgTable, serial, integer, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { organizationsTable } from "./organizations";

// A connected mailbox for an organization (e.g. Gmail via OAuth) used to send certificates.
export const emailAccountsTable = pgTable(
  "email_accounts",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id").notNull().references(() => organizationsTable.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("gmail"),
    email: text("email").notNull(),
    refreshToken: text("refresh_token").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    orgProvider: uniqueIndex("email_accounts_org_provider_idx").on(t.orgId, t.provider),
  }),
);

export type EmailAccount = typeof emailAccountsTable.$inferSelect;
