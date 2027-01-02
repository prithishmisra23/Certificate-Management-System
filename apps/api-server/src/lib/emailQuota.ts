/* Per-organization daily email quota enforcement. */
import { db, certificatesTable, emailLogsTable, organizationsTable } from "@workspace/db";
import { and, eq, gte, sql } from "drizzle-orm";

export interface EmailQuotaStatus {
  quota: number;
  used: number;
  remaining: number;
}

export function getDefaultDailyEmailQuota(): number {
  const parsed = Number.parseInt(process.env.DEFAULT_DAILY_EMAIL_QUOTA ?? "100", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 100;
}

function startOfUtcDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
}

export async function getOrgDailyQuotaStatus(orgId: number): Promise<EmailQuotaStatus> {
  const org = await db.query.organizationsTable.findFirst({
    where: eq(organizationsTable.id, orgId),
    columns: { dailyEmailQuota: true },
  });
  const quota = org?.dailyEmailQuota ?? getDefaultDailyEmailQuota();

  const since = startOfUtcDay();
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(emailLogsTable)
    .innerJoin(certificatesTable, eq(certificatesTable.id, emailLogsTable.certificateId))
    .where(and(eq(certificatesTable.orgId, orgId), gte(emailLogsTable.sentAt, since)));

  const used = row?.count ?? 0;
  return {
    quota,
    used,
    remaining: Math.max(0, quota - used),
  };
}
