/* The printable HTML for one certificate (shared by the HTML and PDF routes). */
import { db, templatesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { renderCertificatePage, DEFAULT_TEMPLATE_HTML } from "./certificateRender";
import { linkedInAddUrl } from "./certificateLinks";

export interface CertificateLike {
  certificateId: string;
  recipientName: string;
  eventName: string;
  issueDate: string;
  templateId: number | null;
  verificationUrl: string;
}

export async function buildCertificateHtml(cert: CertificateLike, orgName: string): Promise<string> {
  const template = cert.templateId
    ? await db.query.templatesTable.findFirst({ where: eq(templatesTable.id, cert.templateId) })
    : null;
  return renderCertificatePage(template?.templateHtml ?? DEFAULT_TEMPLATE_HTML, {
    name: cert.recipientName,
    event: cert.eventName,
    date: cert.issueDate,
    certId: cert.certificateId,
    org: orgName,
    verifyUrl: cert.verificationUrl,
    linkedInUrl: linkedInAddUrl(cert, orgName),
  });
}
