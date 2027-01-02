/* Renders a certificate template into a standalone, printable HTML page.
   Placeholders: {{name}} {{event}} {{date}} {{certId}} {{org}} {{verifyUrl}} */

export interface CertificateRenderData {
  name: string;
  event: string;
  date: string;
  certId: string;
  org: string;
  verifyUrl: string;
  linkedInUrl?: string;
  qrDataUrl?: string;
}

export function escapeHtml(value: string): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export const DEFAULT_TEMPLATE_HTML = `<div style="border: 8px solid #1e40af; padding: 60px; text-align: center; font-family: Georgia, serif; min-height: 500px; background: #fafafa;">
  <h1 style="color: #1e40af; font-size: 32px; letter-spacing: 2px;">CERTIFICATE OF COMPLETION</h1>
  <p style="font-size: 20px; margin-top: 30px;">This is to certify that</p>
  <h2 style="font-size: 40px; color: #1e40af; margin: 16px 0; border-bottom: 2px solid #1e40af; display: inline-block; padding-bottom: 8px;">{{name}}</h2>
  <p style="font-size: 18px; margin-top: 20px;">has successfully completed</p>
  <h3 style="font-size: 28px; margin: 12px 0;">{{event}}</h3>
  <p style="font-size: 14px; color: #6b7280; margin-top: 40px;">Issued on {{date}} &bull; Certificate ID: {{certId}}</p>
</div>`;

export const CERTIFICATE_HTML_CSP =
  "default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline'; form-action 'none'; script-src 'unsafe-hashes' 'sha256-MguIPR6qNR8D3B+eAlK+bIRTZe8t3wkOY4B/56Me9FU='";

/** Strip executable scripts, event handlers, embedded frames, and unsafe URIs from user templates. */
export function sanitizeTemplateHtml(html: string): string {
  return String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, "")
    .replace(/<iframe\b[^>]*\/?>/gi, "")
    .replace(/<object\b[^>]*>[\s\S]*?<\/object\s*>/gi, "")
    .replace(/<embed\b[^>]*\/?>/gi, "")
    .replace(/<base\b[^>]*\/?>/gi, "")
    .replace(/<meta\b[^>]*http-equiv\b[^>]*>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\b(href|src|action|formaction|xlink:href)\s*=\s*(['"])\s*(?:javascript|vbscript|data\s*:\s*text\/html):[\s\S]*?\2/gi, '$1=$2#$2');
}

/** Replace the {{placeholders}} in a template with escaped values. */
export function fillTemplate(templateHtml: string, data: CertificateRenderData): string {
  const safeTemplate = sanitizeTemplateHtml(templateHtml);
  const map: Record<string, string> = {
    name: escapeHtml(data.name),
    event: escapeHtml(data.event),
    date: escapeHtml(data.date),
    certId: escapeHtml(data.certId),
    org: escapeHtml(data.org),
    verifyUrl: escapeHtml(data.verifyUrl),
    qr: data.qrDataUrl
      ? `<img src="${escapeHtml(data.qrDataUrl)}" alt="Verification QR code" style="width:110px;height:110px;display:inline-block;">`
      : "",
  };
  return safeTemplate.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(map, key) ? map[key] : match,
  );
}

/** The QR block printed on the certificate corner (links to the verification page). */
function qrBlock(data: CertificateRenderData): string {
  if (!data.qrDataUrl) return "";
  return `<div style="position:absolute;right:24px;bottom:24px;text-align:center;font:10px/1.2 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#475569;">
    <img src="${escapeHtml(data.qrDataUrl)}" alt="Verification QR code" style="width:96px;height:96px;display:block;margin:0 auto 2px;">
    <span>Scan to verify</span>
  </div>`;
}

/** A full, printable HTML document around the certificate body. */
export function renderCertificatePage(templateHtml: string, data: CertificateRenderData): string {
  const tpl = templateHtml || DEFAULT_TEMPLATE_HTML;
  const templateHasQr = /\{\{\s*qr\s*\}\}/.test(tpl);
  const body = fillTemplate(tpl, data);
  const qr = templateHasQr ? "" : qrBlock(data);
  const isFullDocument = /<html[\s>]/i.test(body);
  if (isFullDocument) {
    if (!qr) return body;
    return /<\/body>/i.test(body) ? body.replace(/<\/body>/i, `${qr}</body>`) : body + qr;
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Certificate — ${escapeHtml(data.name)}</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #eef1f6; }
  .sheet { position: relative; width: 1000px; margin: 24px auto; background: #fff; box-shadow: 0 10px 30px rgba(15, 23, 42, .15); }
  .bar { width: 1000px; margin: 16px auto 0; display: flex; gap: 10px; align-items: center; font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  .bar button { padding: 9px 14px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  .bar button.primary { background: #1a2b4c; color: #fff; border-color: #1a2b4c; }
  .bar a { color: #1d4ed8; }
  @media print {
    html, body { background: #fff; }
    .bar { display: none !important; }
    .sheet { width: auto; margin: 0; box-shadow: none; }
    @page { size: A4 landscape; margin: 0; }
  }
</style>
</head>
<body>
  <div class="bar">
    <button class="primary" onclick="window.print()">Print / Save as PDF</button>
    <a href="${escapeHtml(data.verifyUrl)}" target="_blank" rel="noopener">Verification page</a>
    ${data.linkedInUrl ? `<a href="${escapeHtml(data.linkedInUrl)}" target="_blank" rel="noopener">Add to LinkedIn</a>` : ""}
    <span>Certificate ID: ${escapeHtml(data.certId)}</span>
  </div>
  <div class="sheet">${body}${qr}</div>
</body>
</html>`;
}
