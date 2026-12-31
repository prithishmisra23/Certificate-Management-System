# CertStack

CertStack is a multi-tenant certificate issuance and verification platform for institutions, training providers, and event organizers.

It provides organization accounts, reusable HTML templates, CSV-based bulk issuance, certificate records, public verification pages, and SMTP delivery. The codebase is maintained as an independent product and deployed on infrastructure configured by its maintainers.

## Architecture

- **Web:** React 19, Vite, TypeScript, Tailwind CSS, shadcn-style UI components
- **API:** Node.js, Express 5, TypeScript
- **Authentication:** Clerk
- **Database:** PostgreSQL with Drizzle ORM
- **Object storage:** Google Cloud Storage using Application Default Credentials and V4 signed upload URLs
- **Email:** SMTP via Nodemailer
- **Monorepo:** pnpm workspaces

## Repository layout

```text
apps/
  api-server/       Express API
  certstack/        Main web application
  mockup-sandbox/   Isolated component preview workspace
lib/
  api-client-react/ Generated React Query client
  api-spec/         OpenAPI specification
  api-zod/          Shared API validation and types
  db/               Drizzle schema and database access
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

For production, apply schema changes through a reviewed deployment migration process and take a database backup first.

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

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `PORT` | API | API listen port; defaults to 8080 |
| `CLERK_PUBLISHABLE_KEY` | API | Clerk publishable key |
| `CLERK_SECRET_KEY` | API | Clerk secret key |
| `VITE_CLERK_PUBLISHABLE_KEY` | Web | Clerk publishable key exposed to the browser |
| `APP_URL` | Yes | Canonical public web origin used in verification links |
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
| `TRUST_PROXY` | Optional | Set to `true` only behind a trusted reverse proxy |
| `LOG_LEVEL` | Optional | Pino log level; defaults to `info` |

Never commit real credentials, service-account keys, database URLs, or SMTP passwords.

## Current product capabilities

- Clerk-backed sign-in and organization setup
- Organization-scoped template and certificate CRUD
- CSV-only validation and bulk certificate record creation (up to 10,000 rows per request)
- Unique, high-entropy certificate identifiers
- Public certificate verification endpoint with soft revocation checks
- Printable certificate view with browser Save as PDF support
- Single and bulk SMTP delivery with per-certificate email status logging
- Dashboard and email analytics endpoints
- Signed Google Cloud Storage upload URLs

## Deployment model

CertStack can be deployed on infrastructure owned by the project:

1. **Web:** Vercel, Cloudflare Pages, or any static hosting provider
2. **API:** Railway, Render, Fly.io, AWS, or a container host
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

## Security notes

- Authenticated API routes derive the organization from the verified Clerk user identity.
- Certificate and template queries are scoped to the authenticated organization.
- Verification identifiers use 128 bits of cryptographic randomness.
- Email HTML interpolations are escaped.
- Upload URLs are short-lived and limited to an allowlist of file types and a 10 MB object size (validated when an uploaded object is claimed).
- Private object reads require authentication and an object ACL.
- Configure rate limiting at the API gateway / reverse proxy before exposing public verification and email endpoints to high-volume traffic.

## License

MIT
