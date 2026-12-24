# 🌾 DhaanyaOS

[![Version](https://img.shields.io/badge/Version-1.0.0-15548A?style=flat-square)](./package.json)
[![React](https://img.shields.io/badge/React-19.0-61DAFB?style=flat-square&logo=react&logoColor=000)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-6.2-646CFF?style=flat-square&logo=vite&logoColor=fff)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.0-06B6D4?style=flat-square&logo=tailwindcss&logoColor=fff)](https://tailwindcss.com/)
[![Express](https://img.shields.io/badge/Express-5.0-000000?style=flat-square&logo=express&logoColor=fff)](https://expressjs.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=fff)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_%2B_RLS-3ECF8E?style=flat-square&logo=supabase&logoColor=fff)](https://supabase.com/)
[![Netlify](https://img.shields.io/badge/Frontend-Netlify-00C7B7?style=flat-square&logo=netlify&logoColor=fff)](https://dhaanyaos.netlify.app)
[![Render](https://img.shields.io/badge/Backend_API-Render-46E3B7?style=flat-square&logo=render&logoColor=000)](https://dhaanyaos-api.onrender.com/api/health)

**DhaanyaOS is a multilingual, mobile-first Progressive Web App (PWA) ERP built for Indian dal mills, grain traders, and multi-warehouse agricultural operations. It connects floor-level godown staff and business owners through role-scoped workflows (`OWNER`, `ADMIN`, `EMPLOYEE`) backed by an immutable PostgreSQL stock ledger, normalized multi-unit & actual-weight conversions (`KG`, `QUINTAL`, `METRIC_TONNE`, `BAG`), atomic approval/edit RPCs, automated IST stock reports, and branded Excel & PDF exports.**

---

## 📌 1. Problem Statement & Solution

### The Problem:
Indian dal mills and agricultural trading businesses frequently manage multi-godown inventory using paper registers or disconnected spreadsheets. Floor operations involve mixed measurement units—kilograms, quintals, metric tonnes, and variable-weight sacks/bags—alongside weighbridge actual-weight variances, regional language barriers for warehouse workers, and unverified inward/outward entries that bypass owner oversight. Without an audit-safe ledger, stock discrepancies, capacity overruns, missing party/vehicle details, and end-of-day reconciliation become difficult to trace.

### The Solution:
DhaanyaOS centralizes warehouse, commodity, employee, stock movement, and reporting workflows in a multi-tenant platform powered by Supabase PostgreSQL Row-Level Security (RLS) and a hardened Express 5 API:
- Floor **employees** record multi-line `INWARD` and `OUTWARD` stock movements—including optional actual weights, unit pricing, vehicle/party metadata, and unregistered commodity requests—in **English, हिंदी (Hindi), or मराठी (Marathi)** from any mobile or desktop browser.
- Business **owners and admins** can post direct stock entries, review pending employee submissions, confirm or adjust prices/actual weights, **edit & auto-verify** entries (or modify same-day verified entries before the 12:00 AM IST daily cutoff with tracked before/after field diffs and remarks), **approve**, **reject** (with a mandatory reason), or **restore** entries.
- Stock balances only mutate via PostgreSQL transactional RPCs, writing permanent entries (and reversal revisions when a same-day verified entry is edited) into an append-only ledger protected by database immutability triggers, alongside scheduled Daily/Weekly/Monthly/Yearly IST reports exportable as Excel and PDF.

---

## 🚀 Key Architectural Highlights

- **Immutable Append-Only Stock Ledger & Audit Revisions:** Database triggers (`prevent_stock_ledger_mutation`, `prevent_stock_transaction_delete`, `protect_stock_transaction_header`, and `prevent_stock_review_mutation`) prevent silent updates or deletions on posted transactions, ledger lines, and review records, while `stock_submission_edit_revisions` records linked reversal transactions when an owner edits a same-day verified submission.
- **Atomic RPCs & Idempotent Submissions:** Direct posting, employee submission/editing/withdrawal, and owner approval/editing/rejection/restoration execute inside Supabase PostgreSQL RPCs (`post_stock_transaction`, `submit_stock_transaction`, `edit_stock_transaction_submission`, `withdraw_stock_transaction_submission`, `approve_stock_transaction_submission`, `owner_edit_stock_transaction_submission`, `reject_stock_transaction_submission`, `restore_stock_transaction_submission`) using idempotency keys and optimistic concurrency (`expectedUpdatedAt`).
- **Normalized Multi-Unit & Actual-Weight Inventory Engine:** Supports commodity quantities entered in `KG`, `QUINTAL`, `METRIC_TONNE`, and `BAG` (with configurable `bag_weight_kg`), optional weighbridge `actual_weight` overrides (`KG`, `QUINTAL`, `METRIC_TONNE`), and per-unit pricing (`price_per_unit`, `price_unit`), computing effective weights and tracking per-warehouse utilization against `total_capacity_kg` (or dynamically against stored volume when capacity is unconfigured).
- **Automated IST Stock Report Scheduler & Branded Exports:** Built-in IST scheduler (`stock-reports-scheduler.ts`) automatically generates **Daily** (12:00 AM IST), **Weekly** (Sunday 12:30 AM IST), **Monthly** (1st at 1:00 AM IST), and **Yearly** (Jan 1 at 2:00 AM IST) snapshots with startup catch-up, plus on-demand live generation and DhaanyaOS-branded `.xlsx` (`exceljs`) and `.pdf` (`pdfmake`) exports.
- **Frictionless Employee Phone Auth:** Employees invited by mobile number authenticate using a deterministic internal identity mapping (`emp.{digits}@auth.dhaanyaos.internal` via `apps/web/src/lib/phoneAuth.ts`) and password—eliminating mandatory SMS OTP dependency while preserving Supabase Auth security.
- **Role-Scoped Routing, SWR Caching & Live Health Checks:** Routes automatically scope by membership role (`/owner/*` and `/employee/*` via `RoleHomeRedirect` and `ProtectedRoute`), client queries use in-memory SWR caching + tag invalidation (`queryCache.ts` & `useQueryTagSync`) for instant page switching and live sync, and `SystemStatusBadge` surfaces backend readiness via `/api/health`.

---

## ✨ 2. Core & Advanced Features

### 🔹 Core Features:
- **Multi-Tenant Business Onboarding:** Register businesses, verify current memberships (`GET /api/businesses/current`), and isolate every query by `business_id` and Supabase RLS.
- **Warehouse & Capacity Management:** Create, edit (via floating modal + confirmation prompt), and activate/deactivate warehouses (`WH-XXX` codes, address, city, state, storage focus, and optional `total_capacity_kg`), assign allowed commodities, and visualize live capacity fill via `WarehouseStockDonut` with logo-derived stock level palettes (`colorPalette.ts`).
- **Employee Invitations & Warehouse Access Control:** Generate employee invitations by mobile number, verify/accept invite links (`/accept-invitation`), and assign employees to specific active warehouses (`PUT /api/employees/:userId/warehouses`).
- **Commodity Catalogue & Unregistered Commodity Intake:** Search, add, rename, and toggle commodities with case-insensitive duplicate prevention. Employees can submit unregistered commodities for owner review (`POST /api/commodity-submissions/:id/review`).
- **Direct Stock Entry & Two-Stage Approval Workflow:**
  - Employees submit `INWARD` / `OUTWARD` stock movements across assigned warehouses (`/employee/stock-movement`), edit pending entries, or withdraw pending submissions with confirmation summaries (`WithdrawSubmissionSummary`).
  - Owners/Admins post direct stock transactions (`/owner/stock-movement`), review pending submissions (`/owner/stock-approvals`) to **approve**, **edit & verify** (`OwnerEditSubmissionModal` before 12:00 AM IST cutoff), **reject** (with reason), or **restore**, and inspect `"Edited by Owner"` field/line diffs and remarks.
- **Unified Stock History & Scoped Transaction Ledgers:** Dedicated paginated `/owner/stock-history` and scoped history sections across Warehouse, Employee, and Commodity detail views with searchable combobox filters, custom `FloatingDatePicker` calendars, mobile filter/detail modals, and filtered Excel/PDF exports.
- **Automated Daily, Weekly, Monthly & Yearly Stock Reports:** Dedicated `/owner/stock-reports` portal displaying opening/inward/outward/closing balances and movement details (with actor, pricing, and metadata), live snapshot generation, and Excel/PDF downloads.

### 🌟 Bonus & Advanced Capabilities:
- **Natural Trilingual UI with Persistent User Preferences:** Instant switching between **English**, **हिंदी**, and **मराठी** (`LanguageContext` & `LanguageSelector`) using everyday spoken terminology, synced with backend user preferences (`PATCH /api/auth/preferences`).
- **Human-Readable Floating Action Alerts:** Centralized `SuccessDialog` + `StockActionSummaryCard` displays warehouse, movement type, date, document number (`STK-...`), commodity lines, weights, pricing, and remarks/reasons for every submit, edit, withdraw, approve, reject, restore, and direct post action.
- **Installable Offline-Aware PWA:** Configured with `vite-plugin-pwa` (`registerType: 'autoUpdate'`), custom manifest icons (`pwa-192x192.png`, `pwa-512x512.png`, `apple-touch-icon.png`), and mobile-first responsive dialogs (`FloatingDetailModal`, `FloatingCombobox`, `FloatingDatePicker`).
- **DhaanyaOS Themed UI, Shimmer Skeletons & Light/Dark Mode:** Consistent Navy (`#15548A`), Grain Gold (`#F4B51B`), Cyan (`#258DB1`), and dark-slate tokens (`ThemeContext`, `ThemeToggle`, `BrandLogo`, `ShimmerSkeletons`) with dark/light theme assets and progressive section rendering.
- **Live Backend Status Monitoring:** `SystemStatusBadge` polls `/api/health` so users immediately know when the Render backend is `System Online` or waking from free-tier sleep (`System Offline`).
- **Dev Tunnel Support:** Built-in `npm run dev:tunnel` script (`cloudflared tunnel --url http://localhost:5173`) paired with `.trycloudflare.com` CORS allowlisting in Express development mode and Vite `allowedHosts: true` proxying.

---

## 🛠️ 3. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend Framework** | React 19 (`react` `^19.0.0`, `react-dom` `^19.0.0`), TypeScript `^5.7.3`, React Router DOM `^7.3.0` |
| **Build & Styling** | Vite `^6.2.0`, Tailwind CSS `^4.0.12` (`@tailwindcss/vite`), Lucide React `^1.16.0`, `vite-plugin-pwa` `^0.21.1` |
| **Backend API** | Node.js (npm workspaces), Express `^5.0.1`, TypeScript `^5.7.3`, `tsx` `^4.19.3`, Helmet `^8.0.0`, CORS `^2.8.5`, Zod `^3.24.2`, `dotenv` `^16.4.7` |
| **Exports & Reporting** | `exceljs` `^4.4.0` (branded `.xlsx` workbooks), `pdfmake` `^0.2.23` (branded `.pdf` reports & ledgers) |
| **Database & Auth** | Supabase (`@supabase/supabase-js` `^2.49.1`), PostgreSQL (Row-Level Security, PL/pgSQL RPCs, Immutability Triggers) |
| **Testing & Diagnostics** | Node.js Test Runner via `tsx --test` (`apps/api/tests/*.test.ts`), PostgreSQL verification scripts (`supabase/diagnostics/*.sql`) |
| **Deployment & Dev Tooling** | Netlify (`apps/web/netlify.toml` SPA routing), Render (`render.yaml` Blueprint), Cloudflare Quick Tunnel (`cloudflared`) |

---

## 🏗️ 4. Architecture & System Flow

```mermaid
flowchart TD
    subgraph Client["Frontend PWA (Netlify / Vite + React 19)"]
        UI["Role-Scoped Views (/owner/* & /employee/*)"]
        AuthCtx["AuthContext, Theme/i18n & SWR Query Cache"]
        WebApi["API Client & Supabase JS SDK"]
        UI --> AuthCtx
        UI --> WebApi
    end

    subgraph ApiServer["Backend API (Render / Express 5)"]
        Health["Health Router (/ & /api/health)"]
        AuthMw["JWT Bearer Auth Middleware (requireAuth)"]
        Routers["Domain Routers (Businesses, Warehouses, Employees, Commodities, Stock, History, Reports)"]
        Exports["Export & Report Engine (exceljs, pdfmake, IST Scheduler)"]
        AuthMw --> Routers
        Routers --> Exports
    end

    subgraph Supabase["Supabase Platform (PostgreSQL + Auth)"]
        SupaAuth["Supabase Auth (JWT Verification)"]
        RLS["Row-Level Security & Business Isolation"]
        RPCs["Atomic RPCs (Post, Submit, Edit, Owner Edit, Withdraw, Approve, Reject, Restore)"]
        Ledger["Immutable Tables (stock_transactions, stock_ledger_entries, balances, reviews, revisions, stock_reports)"]
        RLS --> RPCs
        RPCs --> Ledger
    end

    WebApi -- "HTTPS + Bearer JWT" --> AuthMw
    WebApi -- "GET /api/health (Status Polling)" --> Health
    WebApi -- "Employee Stock RPCs (Submit / Edit / Withdraw)" --> RPCs
    AuthMw -- "Verify Token (getUser)" --> SupaAuth
    Routers -- "Scoped User Client & Service Exports" --> RLS
```

### Repository Layout
```text
DhaanyaOS/
├── apps/
│   ├── api/                        # Express 5 REST API (@dhaanyaos/api)
│   │   ├── src/
│   │   │   ├── config/env.ts       # Zod environment validation & CORS allowlisting
│   │   │   ├── lib/                # Supabase clients, weight/validation helpers, IST report scheduler, Excel/PDF brand & export builders
│   │   │   ├── middleware/         # Auth, error handler, 404 handler
│   │   │   ├── routes/             # 13 domain Express routers (health, auth, business, warehouse, invitation, employee, commodity, stock*)
│   │   │   ├── app.ts              # Helmet, CORS, middleware & route mounting
│   │   │   └── server.ts           # HTTP server, IST report scheduler startup & graceful shutdown
│   │   ├── tests/                  # API unit & integration test suites (5 test files)
│   │   └── .env.example
│   └── web/                        # React 19 + Tailwind v4 PWA (@dhaanyaos/web)
│       ├── public/                 # PWA icons, favicon & brand assets
│       ├── src/
│       │   ├── components/         # Shared UI (BrandLogo, ConfirmDialog, SuccessDialog, Floating*, ShimmerSkeletons, Donut, Layout)
│       │   ├── contexts/           # AuthContext & ThemeContext
│       │   ├── features/           # Auth, onboarding, owner & employee feature modules (stock approvals, history, reports, audit diffs)
│       │   ├── hooks/              # useAutoLoadMore & useQueryTagSync
│       │   ├── i18n/               # English, Hindi & Marathi translations
│       │   ├── lib/                # API wrappers, colorPalette, phoneAuth, queryCache, routes, Supabase & validation
│       │   ├── App.tsx             # Role-scoped React Router tree
│       │   └── main.tsx
│       ├── netlify.toml            # SPA /* -> /index.html 200 rewrite rule
│       ├── vite.config.ts          # Vite, Tailwind v4, PWA & /api dev proxy
│       └── .env.example
├── supabase/
│   ├── migrations/                 # 15 SQL schema, RLS, reporting & RPC migrations (20261203–20261224)
│   └── diagnostics/                # SQL preflight & RPC verification scripts (5 diagnostic files)
├── scripts/                        # Dev helper scripts (check-cloudflared.mjs)
├── color-pallet.md                 # DhaanyaOS logo-derived color palette & stock gradient reference
├── package.json                    # Root npm workspace scripts
└── render.yaml                     # Render Blueprint for @dhaanyaos/api
```

---

## 🌐 5. Live Demo & Deployed URLs

| Service | Platform | URL | Notes |
| :--- | :--- | :--- | :--- |
| **Web Application (PWA)** | Netlify | [https://dhaanyaos.netlify.app](https://dhaanyaos.netlify.app) | Configured with SPA fallback in [apps/web/netlify.toml](./apps/web/netlify.toml) |
| **REST Backend API** | Render | [https://dhaanyaos-api.onrender.com](https://dhaanyaos-api.onrender.com) | Blueprint defined in [render.yaml](./render.yaml) |
| **API Health Endpoint** | Render | [https://dhaanyaos-api.onrender.com/api/health](https://dhaanyaos-api.onrender.com/api/health) | Polled by `SystemStatusBadge` for live online/offline status |

> [!NOTE]
> The backend runs on Render's `free` plan and spins down after periods of inactivity. When waking up, the top bar displays **System Offline** until `/api/health` responds with `200 OK`, then automatically switches to **System Online**.

---

## 💻 6. Step-by-Step Local Setup Instructions

### Prerequisites
- **Node.js** (v20+ LTS recommended; `@types/node` `^22.13.10` configured) & **npm** (with workspace support)
- An active **Supabase** project (URL, `anon` key, and `service_role` key)
- *(Optional)* **Cloudflare Tunnel (`cloudflared`)** if testing mobile/remote devices via `npm run dev:tunnel`
  - On Windows, install it with `winget install --id Cloudflare.cloudflared --exact`. Restart the terminal or VS Code after installation so the updated PATH is loaded.

### 1. Clone the Repository & Install Dependencies
```bash
git clone <your-repository-url>
cd DhaanyaOS
npm install
```

### 2. Apply Supabase Database Migrations
Run the SQL migration scripts in [supabase/migrations](./supabase/migrations) against your Supabase PostgreSQL instance (via Supabase SQL Editor or CLI) in chronological order:
1. `20261203_warehouse_improvements.sql`
2. `20261204_employee_invitations.sql`
3. `20261204_accept_employee_invitation.sql`
4. `20261205_warehouse_assignments_rpc.sql`
5. `20261208_commodity_review_rpc.sql`
6. `20261210_stock_ledger_schema.sql`
7. `20261210_stock_submission_rpc.sql`
8. `20261210_stock_posting_rpc.sql`
9. `20261210_stock_review_rpc.sql`
10. `20261211_warehouse_capacity.sql`
11. `20261213_stock_metadata_pricing_rpcs.sql`
12. `20261215_warehouse_stock_history_rpc.sql`
13. `20261217_stock_reports.sql`
14. `20261223_actual_weight_tracking.sql`
15. `20261224_owner_submission_edit_and_remarks.sql`

### 3. Create Local Environment Files
Copy the example templates into `.env` files for both workspaces and populate your Supabase credentials (see [Environment Variables](#-7-environment-variables)):
```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

### 4. Start Local Development Servers
Run the backend API and frontend dev server in separate terminals from the repository root:
```bash
# Terminal 1 — Express API (http://localhost:4000)
npm run dev:api

# Terminal 2 — Vite React PWA (http://localhost:5173, proxies /api -> localhost:4000)
npm run dev:web
```
*(Optional)* To expose your local Vite dev server to a phone for PWA/mobile testing:
```bash
npm run dev:tunnel
```
Start `npm run dev:web` first. The tunnel creates a temporary public URL; no Cloudflare account is required.

### 5. Build for Production
Verify both workspaces compile cleanly before deploying:
```bash
npm run build:api
npm run build:web
```

---

## 🔐 7. Environment Variables

Never commit `.env` files containing live keys. Configure the following variables based on [apps/api/.env.example](./apps/api/.env.example) and [apps/web/.env.example](./apps/web/.env.example):

```env
# ==========================================
# Backend API — apps/api/.env (Render / Local)
# ==========================================
PORT=4000
NODE_ENV=development
WEB_ORIGIN=http://localhost:5173
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

# ==========================================
# Frontend Web — apps/web/.env (Netlify / Local)
# ==========================================
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
# Optional for separate production API origin (leave unset locally to use Vite /api proxy)
VITE_API_URL=https://your-api.onrender.com
```

---

## 🧪 8. Verified Tests & API Reference

### Automated Unit & Integration Tests
The backend includes test coverage across [apps/api/tests](./apps/api/tests) using the Node.js test runner (`tsx --test tests/*.test.ts`):
- **`commodity.integration.test.ts`:** Owner commodity lifecycle, Admin catalogue & warehouse assignments, Employee RBAC enforcement, unregistered commodity submissions, and cross-business isolation.
- **`stock-validation.test.ts` & `stock-reports.test.ts`:** Multi-unit & actual-weight conversion validation plus IST report window & snapshot generation logic.
- **`warehouse-history-validation.test.ts` & `warehouse-history-export.test.ts`:** History query/filter validation and Excel/PDF export generation.

Run API type-checking and tests (ensure valid Supabase test environment configuration when running live integration tests):
```bash
npm run typecheck --workspace=@dhaanyaos/api
npm test --workspace=@dhaanyaos/api
```

### Database Preflight & RPC Diagnostic Scripts
For verifying PostgreSQL schema constraints, immutability triggers, actual-weight tracking, and RPC permissions inside Supabase SQL Editor, see [supabase/diagnostics](./supabase/diagnostics):
- `stock_ledger_preflight.sql`
- `stock_submission_rpc_test.sql`
- `stock_posting_rpc_test.sql`
- `stock_review_rpc_test.sql`
- `actual_weight_tracking_test.sql`

### API Endpoint & RPC Overview

| Domain | Endpoints / RPCs | Access Scope |
| :--- | :--- | :--- |
| **Health** | `GET /`, `GET /health`, `GET /api`, `GET /api/health` | Public |
| **Auth & Preferences** | `GET /api/auth/me`, `GET /api/auth/preferences`, `PATCH /api/auth/preferences` | Authenticated |
| **Businesses** | `POST /api/businesses`, `GET /api/businesses/current`, `GET /api/businesses/me`, `GET /api/businesses` | Authenticated |
| **Warehouses** | `GET /api/warehouses`, `GET /api/warehouses/:id`, `POST /api/warehouses`, `PATCH /api/warehouses/:id`, `PUT /api/warehouses/:id`, `GET/POST/DELETE /api/warehouses/:id/commodities` | Tenant-Scoped / Owner-Admin Writes |
| **Invitations & Staff** | `POST /api/invitations`, `GET /api/invitations/verify`, `POST /api/invitations/accept`, `GET /api/employees`, `GET/PUT /api/employees/:userId/warehouses` | Public Verify / Owner-Admin Management |
| **Commodities** | `GET /api/commodities`, `POST /api/commodities`, `PATCH /api/commodities/:id` | Tenant Read / Owner-Admin Write |
| **Commodity Intake** | `POST /api/commodity-submissions`, `GET /api/commodity-submissions/mine`, `GET /api/commodity-submissions`, `POST /api/commodity-submissions/:id/review` | Employee Submit / Owner-Admin Review |
| **Stock Ledger & Overview** | `GET /api/stock/overview`, `GET /api/stock/warehouses/:warehouseId`, `POST /api/stock/transactions`, `GET /api/stock/transactions` | Role & Warehouse Scoped / Owner-Admin Direct Post |
| **Stock History & Exports** | `GET /api/stock/history`, `GET /api/stock/history/export`, `GET /api/stock/warehouses/:warehouseId/history*` | Owner-Admin / Scoped History & Export (`xlsx` / `pdf`) |
| **Stock Reports** | `GET /api/stock/reports`, `POST /api/stock/reports/generate`, `GET /api/stock/reports/:reportId`, `GET /api/stock/reports/:reportId/export` | Owner-Admin Scheduled & Live Reports (`xlsx` / `pdf`) |
| **Stock Approvals & Edits** | `GET /api/stock-submissions`, `GET /api/stock-submissions/mine`, `GET /api/stock-submissions/:id`, `GET /api/stock-submissions/:id/reviews`, `POST /api/stock-submissions/:id/{approve,reject,restore}`, `PUT /api/stock-submissions/:id/owner-edit` | Employee Own / Owner-Admin Review & Same-Day Edit |
| **Employee Stock RPCs** | `submit_stock_transaction`, `edit_stock_transaction_submission`, `withdraw_stock_transaction_submission` | Authenticated Employee (Supabase RPC) |

---

## 📄 9. License

This workspace is currently marked `"private": true` in [package.json](./package.json) with no standalone `LICENSE` file distributed in the repository. Contact the repository owner for licensing or reuse terms.
