# CertStack Workspace

## Overview

CertStack is a full-stack SaaS platform for certificate generation, verification, and distribution. Built as a pnpm monorepo using TypeScript.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Auth**: Clerk (`@clerk/react`, `@clerk/express`)
- **Storage**: Replit Object Storage (GCS)
- **Email**: Nodemailer
- **Frontend**: React + Vite + TailwindCSS + shadcn/ui

## Architecture

```
artifacts/
  certstack/          — React+Vite frontend (port 5173, path /)
  api-server/         — Express API server (port 8080, path /api)
lib/
  api-spec/           — OpenAPI spec + codegen
  api-zod/            — Generated Zod schemas
  api-client-react/   — Generated React Query hooks
  db/                 — Drizzle ORM schema + migrations
  object-storage-web/ — GCS object storage helpers
```

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/db run seed` — seed demo data

## Database Schema

- `organizations` — Clerk user → org mapping (name, email, logoUrl)
- `templates` — Certificate HTML templates with color/font settings
- `certificates` — Generated certs (recipientName, recipientEmail, eventName, issueDate, certificateId, emailStatus)
- `email_logs` — Email delivery history

## Features

- **Org setup** — First-time setup flow to create your organization
- **Templates** — Create/edit HTML certificate templates with live preview
- **Certificates** — List, search, paginate, send emails, copy verification links
- **Upload CSV** — Bulk generate certificates from CSV (name, email, event, issueDate)
- **Verify** — Public `/verify/:id` page with LinkedIn integration
- **Dashboard** — Analytics with top events chart and recent activity
- **Settings** — Organization profile management

## Port Allocation

| Service    | Port | Path  |
|------------|------|-------|
| certstack  | 5173 | /     |
| api-server | 8080 | /api  |

## Environment Secrets

- `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `VITE_CLERK_PUBLISHABLE_KEY` — Clerk auth
- `DEFAULT_OBJECT_STORAGE_BUCKET_ID`, `PUBLIC_OBJECT_SEARCH_PATHS`, `PRIVATE_OBJECT_DIR` — GCS storage
- `SESSION_SECRET` — Express session
- `DATABASE_URL` — PostgreSQL connection

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
