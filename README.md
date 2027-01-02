# CertStack

CertStack is a multi-tenant certificate issuance and verification platform for institutions, training providers, and event organizers — hackathons, competitions, workshops, college events.

An organizer uploads a design, puts in the participant names (typed or CSV), and gets certificates with a unique ID, a verification link and a QR code — as PDF, as PNG, or as one ZIP, and can email them to everyone.

## What it does

**For the organizer**

- **Certificate design** — pick a saved template, or upload a design image (PNG/JPG/WEBP) and drag the fields (name, event, date, certificate ID, organization) onto it.
- **Participants** — type names (one per line, `Name` or `Name, email`) or upload a CSV; the columns `name`, `email`, `event`, `issueDate` are detected automatically.
- **Generate** — one click creates the certificates immediately.
- **Download** — each certificate as PDF or PNG; the whole batch as a **PDF ZIP** or a **Photo folder (ZIP)**; more than 200 certificates run as a background job with progress.
- **Email** — send the certificate to every participant who has an email; the Certificates page can send pending emails 100 at a time. **Connect Gmail** in Settings and the mail goes out from the organization's own Gmail account (OAuth, gmail.send scope) instead of the server SMTP.
- **Certificate ID** — `CERT-<year>-<orgId>-<random hex>` (128 bits), printed on the certificate and shown after generating.
- **Share** — every certificate has a public verification page, a QR code on the certificate, and an **Add to LinkedIn** link (LinkedIn's "Add to profile → Certification" form, pre-filled).
- **Templates, dashboard, analytics, settings** — organization-scoped.

**For the participant**

- Open the verification link (no login needed): see the certificate, download the PDF/PNG, copy the link, add it to LinkedIn.
- **Save to my profile** (Clerk sign-in): the certificate lands in **My certificates**, where they can open it, copy the link, show the QR or remove it.

## Architecture

- **Web:** React 19, Vite, TypeScript, Tailwind CSS, shadcn-style UI components
- **API:** Node.js, Express 5, TypeScript
- **Authentication:** Clerk
- **Database:** PostgreSQL with Drizzle ORM
- **Object storage:** Google Cloud Storage using Application Default Credentials and V4 signed upload URLs
- **Email:** SMTP via Nodemailer
- **PDF / PNG rendering:** headless Chrome via `puppeteer-core` (on the API server)
- **ZIP export:** `archiver`; **QR codes:** `qrcode`
- **Monorepo:** pnpm workspaces

## Repository layout

```text
apps/
  api-server/       Express API
    src/routes/     certificates, templates, verification, organizations, storage, analytics, me
    src/lib/        certificateRender, certificatePage, certificatePdf, certificateLinks, exportJob, objectStorage
  certstack/        Main web application
    src/pages/      dashboard, templates, generate, certificates, upload-csv, my-certificates, verify, settings, setup
    src/components/ design-editor (drag-and-drop field placement)
  mockup-sandbox/   Isolated component preview workspace
lib/
  api-client-react/ Generated React Query client
  api-spec/         OpenAPI specification
  api-zod/          Shared API validation and types
  db/               Drizzle schema and database access
    migrations/     0001 revocation, 0002 export_jobs, 0003 saved_certificates
scripts/            Repository utilities
```

## Local development

### Requirements

- Node.js 20 or newer
- pnpm 10 or newer
- PostgreSQL
- A Clerk application
- A Google Cloud Storage bucket (needed for uploads)
- SMTP credentials (needed for email delivery)
- **Chrome or Chromium** on the API machine — required for certificate PDF and PNG rendering (set `CHROME_PATH` if it is not in a usual location)

### Install

```bash
corepack enable
pnpm install
cp .env.example .env
```

Set the values in `.env` before starting the services. Create `secrets/postgres_password.txt` with a strong local password and set `POSTGRES_PASSWORD_FILE` to that path; Docker Compose mounts it as a secret for PostgreSQL.

### Database

The API expects a PostgreSQL connection string in `DATABASE_URL`. Apply the current Drizzle schema:

```bash
pnpm --filter @workspace/db push
```

The SQL migrations in `lib/db/migrations/` (`0001` revocation, `0002` export jobs, `0003` saved certificates) describe the same changes for environments that apply SQL by hand. For production, apply schema changes through a reviewed deployment migration process and take a database backup first.

### Run the API

```bash
pnpm --filter @workspace/api-server run dev
```

The API listens on `PORT` (default 8080). Health check: `GET /api/healthz`.

### Run the web app

In a second terminal:

```bash
pnpm --filter @workspace/certstack run dev
```

The web app defaults to port 5173 and proxies `/api` to `http://localhost:8080`. Override the target with `API_PROXY_TARGET`.

## The generate flow

1. **Design** — `Generate → Upload design image` → drag the fields on the image → *Save design* (creates a template and selects it). Or pick an existing template.
2. **Recipients** — *Type names* (`Name` or `Name, email` per line) or *Upload CSV*; columns are detected (`name`, `email`, `event`, `issueDate`), preview shows the first rows.
3. **Generate** — creates the certificates and shows them with Open / Print / PDF / PNG / LinkedIn per certificate.
4. **Download** — *PDF ZIP* or *Photo folder (ZIP)*; above 200 certificates the export runs as a background job and shows progress.
5. **Email** — tick *Email the certificates after generating*, or use *Send pending (100 at a time)* on the Certificates page.

## API overview

| Method | Path | What it does |
| --- | --- | --- |
| POST | `/api/certificates/generate` | Create certificates from typed names or CSV rows (template, event, issue date) |
| POST | `/api/certificates/upload-csv` | Create certificates from CSV rows (validated, up to 10,000) |
| GET | `/api/certificates` | List certificates (search, template filter, paging) |
| GET | `/api/certificates/:id/certificate` · `.pdf` · `.png` | Printable HTML / PDF / PNG of one certificate (owner) |
| GET | `/api/verify/:certificateId` | Public verification: recipient, issuer, event, date, LinkedIn link |
| GET | `/api/verify/:certificateId/certificate` · `.pdf` · `.png` | Public printable HTML / PDF / PNG |
| GET | `/api/certificates/export/zip?format=pdf\|png` | ZIP of up to 200 certificates (PDF or PNG) |
| POST | `/api/certificates/export/jobs` · GET `…/:id` · GET `…/:id/download` | Background ZIP export for large batches |
| POST | `/api/certificates/send-bulk` · `/send-email` · `/send-pending` | Send emails (bulk, single, or pending 100 at a time) |
| GET/POST/DELETE | `/api/me/certificates` | Participant: list, save, remove certificates on their profile |
| GET/POST/PATCH/DELETE | `/api/templates` | Certificate templates (HTML with `{{name}} {{event}} {{date}} {{certId}} {{org}} {{qr}}`) |
| GET | `/api/dashboard`, `/api/analytics` | Dashboard and email analytics |

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `PORT` | API | API listen port; defaults to 8080 |
| `CLERK_PUBLISHABLE_KEY` | API | Clerk publishable key |
| `CLERK_SECRET_KEY` | API | Clerk secret key |
| `VITE_CLERK_PUBLISHABLE_KEY` | Web | Clerk publishable key exposed to the browser |
| `APP_URL` | Yes | Canonical public web origin used in verification links (and QR codes) |
| `CORS_ORIGINS` | Yes | Comma-separated allowed web origins |
| `VITE_API_BASE_URL` | Optional | Absolute API origin when web and API use different domains |
| `API_PROXY_TARGET` | Local | Local Vite proxy target |
| `GCS_BUCKET_NAME` | Storage | Google Cloud Storage bucket |
| `GCS_PRIVATE_PREFIX` | Storage | Private object prefix; defaults to `private` |
| `GCS_PUBLIC_PREFIXES` | Storage | Comma-separated public prefixes; defaults to `public` |
| `GOOGLE_APPLICATION_CREDENTIALS` | Storage | Path to a service-account JSON key; alternatively use workload identity / ADC |
| `SMTP_HOST` | Email | SMTP host |
| `SMTP_PORT` | Email | SMTP port; defaults to 587 |
| `SMTP_SECURE` | Email | Set to `true` for implicit TLS |
| `SMTP_USER` | Email | SMTP username |
| `SMTP_PASS` | Email | SMTP password |
| `FROM_EMAIL` | Email | Verified sender address |
| `CHROME_PATH` | PDF/PNG | Path to Chrome/Chromium for certificate PDF and PNG rendering |
| `GOOGLE_CLIENT_ID` | Gmail | Google Cloud OAuth client id (Gmail sending) |
| `GOOGLE_CLIENT_SECRET` | Gmail | Google Cloud OAuth client secret |
| `GOOGLE_REDIRECT_URI` | Gmail | Must match the OAuth client redirect URI: `<API origin>/api/oauth/gmail/callback` |
| `EXPORT_DIR` | Optional | Where background ZIP exports are written; defaults to a temp folder |
| `TRUST_PROXY` | Optional | Set to `true` only behind a trusted reverse proxy |
| `LOG_LEVEL` | Optional | Pino log level; defaults to `info` |

Never commit real credentials, service-account keys, database URLs, or SMTP passwords.

## Deployment model

CertStack can be deployed on infrastructure owned by the project:

1. **Web:** Vercel, Cloudflare Pages, or any static hosting provider
2. **API:** Railway, Render, Fly.io, AWS, or a container host — **must have Chrome/Chromium installed** for PDF/PNG rendering
3. **Database:** Managed PostgreSQL (for example, Neon, Supabase, or RDS)
4. **Storage:** Google Cloud Storage with a dedicated service account or workload identity
5. **Authentication:** Your own Clerk application and keys
6. **Email:** Your own SMTP provider and verified sending domain

Set `APP_URL` and `CORS_ORIGINS` to the deployed web origin. Set `VITE_API_BASE_URL` only when the API is hosted on a different origin.

## Quality checks

```bash
pnpm run typecheck
pnpm run build
```

CI runs both on every push.

## Security notes

- Authenticated API routes derive the organization from the verified Clerk user identity.
- Certificate and template queries are scoped to the authenticated organization; participant routes (`/api/me/*`) are scoped to the signed-in user.
- Verification identifiers use 128 bits of cryptographic randomness.
- Email HTML interpolations are escaped.
- Upload URLs are short-lived and limited to an allowlist of file types and a 10 MB object size (validated when an uploaded object is claimed).
- Private object reads require authentication and an object ACL.
- Configure rate limiting at the API gateway / reverse proxy before exposing public verification and email endpoints to high-volume traffic.

## License

MIT
