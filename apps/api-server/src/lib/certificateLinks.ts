/* Links that make a certificate usable outside the app: its verification page
   and LinkedIn's "Add to profile" (Certifications) form. */

export interface CertificateLinkInput {
  certificateId: string;
  eventName: string;
  issueDate: string; // YYYY-MM-DD
  verificationUrl: string;
}

export function linkedInAddUrl(cert: CertificateLinkInput, orgName: string): string {
  const [issueYear, issueMonth] = String(cert.issueDate).split("-").map(Number);
  const params = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: cert.eventName,
    organizationName: orgName,
    issueYear: String(issueYear || ""),
    issueMonth: String(issueMonth || ""),
    certUrl: cert.verificationUrl,
    certId: cert.certificateId,
  });
  return `https://www.linkedin.com/profile/add?${params.toString()}`;
}

/** The public verification page URL for a certificate id. */
export function verificationUrlFor(certificateId: string): string {
  const configured = process.env.APP_URL ?? process.env.PUBLIC_APP_URL ?? "http://localhost:5173";
  const base = new URL(configured);
  if (!["http:", "https:"].includes(base.protocol)) throw new Error("APP_URL must use HTTP or HTTPS");
  return new URL(`/verify/${encodeURIComponent(certificateId)}`, base).toString();
}
