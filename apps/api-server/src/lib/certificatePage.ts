/* The printable HTML for one certificate (shared by the HTML and PDF routes). */
import { db, templatesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { renderCertificatePage, DEFAULT_TEMPLATE_HTML } from "./certificateRender";
import { linkedInAddUrl } from "./certificateLinks";
import QRCode from "qrcode";

export interface CertificateLike {
  certificateId: string;
  recipientName: string;
  eventName: string;
  issueDate: string;
  templateId: number | null;
  verificationUrl: string;
}

/** PNG data URL of a QR code pointing at the verification page. */
async function qrFor(url: string): Promise<string | undefined> {
  try {
    return await QRCode.toDataURL(url, { width: 220, margin: 1, errorCorrectionLevel: "M" });
  } catch {
    return undefined;
  }
}

export async function buildCertificateHtml(cert: CertificateLike, orgName: string): Promise<string> {
  const template = cert.templateId
    ? await db.query.templatesTable.findFirst({ where: eq(templatesTable.id, cert.templateId) })
    : null;
  const qrDataUrl = await qrFor(cert.verificationUrl);
  return renderCertificatePage(template?.templateHtml ?? DEFAULT_TEMPLATE_HTML, {
    name: cert.recipientName,
    event: cert.eventName,
    date: cert.issueDate,
    certId: cert.certificateId,
    org: orgName,
    verifyUrl: cert.verificationUrl,
    linkedInUrl: linkedInAddUrl(cert, orgName),
    qrDataUrl,
  });
}
