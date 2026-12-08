# Diagnostic Health Monitoring System

A connected, full-stack clinical diagnostic and laboratory information management platform built with TypeScript, React, Tailwind CSS, Express, SQLite (`node:sqlite`), and server-side PDFKit report generation.

> **Clinical Safety Notice:** All seeded patients, laboratory results, and reference intervals in this repository are illustrative **DEMO DATA**. Before any clinical deployment, an accredited laboratory must validate all reference intervals, analytical methods, critical thresholds, and clinical workflows. This platform flags laboratory findings for clinical review; it does not diagnose disease or establish causality.

---

## Key Capabilities

- **Diagnostic Health Overview (Dashboard):** Database-driven investigation counts, period comparisons, normal/abnormal/critical parameter breakdown, mutually exclusive status distribution bar, recent diagnostic activity table, pending verification queue, and quick report export.
- **Patient Management & Clinical Profile:** Identity strip, personal demographics, medical history (allergies, medications, conditions, clinical notes), chronological diagnostic results, and report archive.
- **Diagnostic Test Catalogue & Reference-Range Engine:** 9 diagnostic categories (CBC, LFT, KFT, Cardiac, Lipid, Glucose, Inflammatory, Immune, Toxicity-Related — oncology excluded) and 55+ configurable tests with age-, sex-, laboratory-, method-, and effective-date-stratified reference intervals and critical thresholds.
- **Laboratory Result Pipeline & Verification Lifecycle:** Manual entry (locked units, plausibility bounds, duplicate prevention), CSV import (preview, column mapping, validation, confirmation), PDF/JPG/PNG upload with mandatory human review before saving, strict verification lifecycle (`Entered -> Validated -> Unverified -> Verified`), and non-destructive versioned corrections with immutable audit logging.
- **Organ Toxicity Surveillance:** Hepatic, renal, hematologic, cardiac, neurological, and exposure monitoring strictly derived from **verified** results (unverified patient-submitted values never generate toxicity alerts), separate single-unit trend charts, and doctor clinical review notes.
- **Health Analytics:** Horizontal reference-range position bars, previous-value deltas, repeated/newly abnormal detection, and interactive historical trend charts with reference-interval bands.
- **Diagnostic Report View & Server-Side PDFs:** Indian pathology laboratory-inspired report template with configurable laboratory letterhead, verified findings table, strictly separated `UNVERIFIED / PATIENT-SUBMITTED RESULTS` section, authenticity hash, page numbers, and medical disclaimer.
- **Role-Based Access Control (RBAC):** Server-side enforcement across `admin`, `doctor`, `lab_professional`, and `patient` roles.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide React
- **Backend:** Node.js 24, Express 4, TypeScript, Zod validation, Multer private uploads, PDFKit
- **Database:** Built-in SQLite (`node:sqlite` with WAL mode, foreign keys, and `BEGIN IMMEDIATE` transactions) for zero-dependency local execution; reference PostgreSQL DDL included in [`server/src/db/postgres.sql`](server/src/db/postgres.sql)
- **Authentication & Security:** `bcryptjs` (12 rounds), HTTP-only cookie sessions with HMAC-SHA256 token hashing, session expiry, rate-limited auth endpoints, Helmet headers, server-side RBAC, private upload storage

---

## Installation & Startup

### Prerequisites
- **Node.js** `>= 22.13` (tested on `v24.20.0`)
- **npm** `>= 10`

### 1. Install dependencies
```bash
npm install
npm --prefix client install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` and adjust as needed:
```env
PORT=4000
NODE_ENV=development
DATABASE_PATH=./data/diagnostic.db
STORAGE_DIR=./storage
SESSION_SECRET=change-this-to-a-long-random-secret-in-production
SESSION_TTL_HOURS=12
CORS_ORIGIN=http://localhost:5173
MAX_UPLOAD_MB=10
```

### 3. Initialize and seed the database
```bash
npm run db:seed
```

### 4. Run in development (API on `:4000`, Web UI on `:5173`)
```bash
npm run dev
```

### 5. Build and run in production
```bash
npm run build
npm start
```

### 6. Run automated & 19-step end-to-end tests
```bash
npm test
```

---

## Demo Login Credentials (DEMO DATA)

| Role | Email | Password | Access Scope |
|---|---|---|---|
| **Administrator** | `admin@dhms.demo` | `DemoAdmin!2026` | Users, laboratories, categories, tests, reference ranges, doctor assignments, audit logs |
| **Doctor / Clinical Reviewer** | `doctor@dhms.demo` | `DemoDoctor!2026` | Assigned patients (`PAT-DEMO-001` to `PAT-DEMO-005`), verified results, toxicity review notes |
| **Laboratory Professional** | `lab@dhms.demo` | `DemoLab!2026` | Lab-01 orders, result entry, result verification/rejection, report generation |
| **Patient** | `patient@dhms.demo` | `DemoPatient!2026` | Own record only (`PAT-DEMO-001` — Aarav Sharma), own reports, self-submitted unverified readings |

*(Secondary doctor `doctor2@dhms.demo` / `DemoDoctor2!2026` is assigned exclusively to `PAT-DEMO-006` to demonstrate strict doctor-patient assignment isolation.)*

### Provisioned Developer / Security Engineer (Not Listed in Operational UI)
- **Route:** `/dev-security` (hidden from operational sidebar navigation; protected server-side by role + TOTP MFA)
- **Email:** `dev@dhms.demo`
- **Password:** `DevSecOps!2026#Secure`
- **TOTP MFA Secret (Base32, RFC 6238):** `JBSWY3DPEHPK3PXP` (add to any authenticator app such as Google Authenticator/1Password/Authy, or generate via `generateTotpCode`)
- **Patient Data Boundary:** Denied access to patient records by default; requires an Admin-approved, time-limited break-glass grant under **Settings → Developer Access Approvals**.

---

## Migrating to PostgreSQL & Adding Actual Laboratory Specifications

1. **PostgreSQL Setup:** Apply [`server/src/db/postgres.sql`](server/src/db/postgres.sql) to your PostgreSQL instance and replace the SQLite connection adapter in `server/src/db/connection.ts` with `pg` or Drizzle/Prisma pointing at `DATABASE_URL`.
2. **Laboratory Branding:** Sign in as Administrator -> **Settings** -> **Laboratories & PDF Branding** to configure real laboratory names, addresses, NABL/ISO accreditation numbers, and clinical disclaimers.
3. **Validated Reference Intervals:** Open **Diagnostic Tests** as Administrator to configure method-specific, age-stratified, sex-specific reference intervals and critical low/high alert thresholds with `effective_from` dates and `is_demo = false`.
4. **Object Storage:** For multi-instance deployments, replace `savePrivateBuffer` / `resolveSafeStoragePath` in `server/src/services/storageService.ts` with private S3/GCS signed-URL storage.
