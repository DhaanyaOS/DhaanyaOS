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

**DhaanyaOS is a multilingual, mobile-first Progressive Web App (PWA) ERP built for Indian dal mills, grain traders, and multi-warehouse agricultural operations. It connects floor-level godown staff and business owners through role-scoped workflows (`OWNER`, `ADMIN`, `EMPLOYEE`) backed by an immutable PostgreSQL stock ledger, normalized multi-unit inventory conversions (`KG`, `QUINTAL`, `METRIC_TONNE`, `BAG`), and atomic approval RPCs.**

---

## 📌 1. Problem Statement & Solution

### The Problem:
Indian dal mills and agricultural trading businesses frequently manage multi-godown inventory using paper registers or disconnected spreadsheets. Floor operations involve mixed measurement units—kilograms, quintals, metric tonnes, and variable-weight sacks/bags—alongside regional language barriers for warehouse workers and unverified inward/outward entries that bypass owner oversight. Without an audit-safe ledger, stock discrepancies, capacity overruns, and unregistered commodity additions become difficult to trace.

### The Solution:
DhaanyaOS centralizes warehouse, commodity, employee, and stock movement management in a multi-tenant platform powered by Supabase PostgreSQL Row-Level Security (RLS) and a hardened Express 5 API:
- Floor **employees** record multi-line `INWARD` and `OUTWARD` stock movements—or request unregistered commodities—in **English, हिंदी (Hindi), or मराठी (Marathi)** from any mobile or desktop browser.
- Business **owners and admins** review pending submissions, inspect line-by-line normalized quantities, and atomically **approve**, **reject** (with a mandatory reason), or **restore** entries.
- Stock balances only mutate upon approval via PostgreSQL transactional RPCs, writing permanent entries into an append-only ledger protected by database immutability triggers.

---

## 🚀 Key Architectural Highlights

- **Immutable Append-Only Stock Ledger:** Database triggers (`prevent_stock_ledger_mutation`, `prevent_stock_transaction_delete`, `protect_stock_transaction_header`, and `prevent_stock_review_mutation`) prevent silent updates or deletions on posted transactions, ledger lines, and review records.
- **Atomic RPCs & Idempotent Submissions:** Stock creation, editing, withdrawal, approval, rejection, and restoration execute inside Supabase PostgreSQL RPCs (`submit_stock_transaction`, `edit_stock_transaction_submission`, `withdraw_stock_transaction_submission`, `approve_stock_transaction_submission`, `reject_stock_transaction_submission`, `restore_stock_transaction_submission`) using idempotency keys and optimistic concurrency (`expectedUpdatedAt`).
- **Normalized Multi-Unit Inventory Engine:** Supports commodity quantities entered in `KG`, `QUINTAL`, `METRIC_TONNE`, and `BAG` (with configurable `bag_weight_kg`), automatically normalizing balances to kilograms and tracking per-warehouse storage utilization against `total_capacity_kg`.
- **Frictionless Employee Phone Auth:** Employees invited by mobile number authenticate using a deterministic internal identity mapping (`emp.{digits}@auth.dhaanyaos.internal` via `apps/web/src/lib/phoneAuth.ts`) and password—eliminating mandatory SMS OTP dependency while preserving Supabase Auth security.
- **Role-Scoped Routing & Resilient Sessions:** Routes automatically scope by business membership role (`/owner/*` and `/employee/*` via `RoleHomeRedirect` and `ProtectedRoute`), refresh expired tokens, recover gracefully from missing auth sessions (`401`), and expose backend cold-start readiness via `/api/health` (`SystemStatusBadge`).

---

## ✨ 2. Core & Advanced Features

### 🔹 Core Features:
- **Multi-Tenant Business Onboarding:** Register businesses, verify current memberships (`GET /api/businesses/current`), and isolate every query by `business_id` and Supabase RLS.
- **Warehouse & Capacity Management:** Create, edit, activate/deactivate warehouses (`WH-XXX` codes, address, city, state, storage focus, and `total_capacity_kg`), assign allowed commodities, and visualize live capacity fill via `WarehouseStockDonut`.
- **Employee Invitations & Warehouse Access Control:** Generate employee invitations by mobile number, verify/accept invite links (`/accept-invitation`), and assign employees to specific active warehouses (`PUT /api/employees/:userId/warehouses`).
- **Commodity Catalogue & Unregistered Commodity Intake:** Search, add, rename, and toggle commodities with case-insensitive duplicate prevention. Employees can submit unregistered commodities for owner review (`POST /api/commodity-submissions/:id/review`).
- **Two-Stage Stock Movement & Approval Workflow:**
  - Employees submit `INWARD` / `OUTWARD` stock movements across assigned warehouses, edit pending entries, or withdraw pending submissions with confirmation summaries (`WithdrawSubmissionSummary`).
  - Owners/Admins inspect submission details, commodity lines, and audit history in `/owner/stock-approvals` to approve, reject, or restore requests.

### 🌟 Bonus & Advanced Capabilities:
- **Trilingual UI with Persistent User Preferences:** Instant switching between **English**, **हिंदी**, and **मराठी** (`LanguageContext` & `LanguageSelector`), synced with backend user preferences (`PATCH /api/auth/preferences`).
- **Installable Offline-Aware PWA:** Configured with `vite-plugin-pwa` (`registerType: 'autoUpdate'`), custom manifest icons (`pwa-192x192.png`, `pwa-512x512.png`, `apple-touch-icon.png`), and mobile-optimized layout controls.
- **DhaanyaOS Themed UI & Light/Dark Mode:** Consistent Navy (`#15548A`), Grain Gold (`#F4B51B`), and Cyan palette (`ThemeContext` & `ThemeToggle`), custom `FloatingSelect` dropdowns, backdrop-blurred `ConfirmDialog` modals, responsive `FloatingDetailModal` views, and lock-scrolled mobile drawer navigation.
- **Live Backend Status Monitoring:** `SystemStatusBadge` polls `/api/health` so users immediately know when the Render backend is `System Online` or waking from free-tier sleep (`System Offline`).
- **Dev Tunnel Support:** Built-in `npm run dev:tunnel` script (`cloudflared tunnel --url http://localhost:5173`) paired with `.trycloudflare.com` CORS allowlisting in Express development mode and Vite `allowedHosts: true` proxying.

---

## 🛠️ 3. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend Framework** | React 19 (`react` `^19.0.0`, `react-dom` `^19.0.0`), TypeScript `^5.7.3`, React Router DOM `^7.3.0` |
| **Build & Styling** | Vite `^6.2.0`, Tailwind CSS `^4.0.12` (`@tailwindcss/vite`), Lucide React `^1.16.0`, `vite-plugin-pwa` `^0.21.1` |
| **Backend API** | Node.js (npm workspaces), Express `^5.0.1`, TypeScript `^5.7.3`, `tsx` `^4.19.3`, Helmet `^8.0.0`, CORS `^2.8.5`, Zod `^3.24.2`, `dotenv` `^16.4.7` |
| **Database & Auth** | Supabase (`@supabase/supabase-js` `^2.49.1`), PostgreSQL (Row-Level Security, PL/pgSQL RPCs, Immutability Triggers) |
| **Testing & Diagnostics** | Node.js Test Runner via `tsx --test` (`apps/api/tests/*.test.ts`), PostgreSQL verification scripts (`supabase/diagnostics/*.sql`) |
| **Deployment & Dev Tooling** | Netlify (`apps/web/netlify.toml` SPA routing), Render (`render.yaml` Blueprint), Cloudflare Quick Tunnel (`cloudflared`) |

---

## 🏗️ 4. Architecture & System Flow

```mermaid
flowchart TD
    subgraph Client["Frontend PWA (Netlify / Vite + React 19)"]
        UI["Role-Scoped Views (/owner/* & /employee/*)"]
        AuthCtx["AuthContext & Theme/i18n Contexts"]
        WebApi["API Client & Supabase JS SDK"]
        UI --> AuthCtx
        UI --> WebApi
    end

    subgraph ApiServer["Backend API (Render / Express 5)"]
        Health["Health Router (/ & /api/health)"]
        AuthMw["JWT Bearer Auth Middleware (requireAuth)"]
        Routers["Domain Routers (Businesses, Warehouses, Employees, Commodities, Stock)"]
        AuthMw --> Routers
    end

    subgraph Supabase["Supabase Platform (PostgreSQL + Auth)"]
        SupaAuth["Supabase Auth (JWT Verification)"]
        RLS["Row-Level Security & Business Isolation"]
        RPCs["Atomic RPCs (Submit, Edit, Withdraw, Approve, Reject, Restore)"]
        Ledger["Immutable Tables (stock_transactions, stock_ledger_entries, balances, reviews)"]
        RLS --> RPCs
        RPCs --> Ledger
    end

    WebApi -- "HTTPS + Bearer JWT" --> AuthMw
    WebApi -- "GET /api/health (Status Polling)" --> Health
    WebApi -- "Employee Stock RPCs (Submit / Edit / Withdraw)" --> RPCs
    AuthMw -- "Verify Token (getUser)" --> SupaAuth
    Routers -- "Scoped User Client & RPCs" --> RLS
```

### Repository Layout
```text
DhaanyaOS/
├── apps/
│   ├── api/                        # Express 5 REST API (@dhaanyaos/api)
│   │   ├── src/
│   │   │   ├── config/env.ts       # Zod environment validation
│   │   │   ├── lib/                # Supabase clients & membership helpers
│   │   │   ├── middleware/         # Auth, error handler, 404 handler
│   │   │   ├── routes/             # 10 domain Express routers
│   │   │   ├── app.ts              # Helmet, CORS, middleware & route mounting
│   │   │   └── server.ts           # HTTP server & graceful shutdown
│   │   ├── tests/                  # API integration test suite
│   │   └── .env.example
│   └── web/                        # React 19 + Tailwind v4 PWA (@dhaanyaos/web)
│       ├── public/                 # PWA icons, favicon & brand assets
│       ├── src/
│       │   ├── components/         # Shared UI (ConfirmDialog, FloatingSelect, Donut, Layout)
│       │   ├── contexts/           # AuthContext & ThemeContext
│       │   ├── features/           # Auth, onboarding, owner & employee feature pages
│       │   ├── i18n/               # English, Hindi & Marathi translations
│       │   ├── lib/                # API wrappers, phoneAuth, routes, Supabase & validation
│       │   ├── App.tsx             # Role-scoped React Router tree
│       │   └── main.tsx
│       ├── netlify.toml            # SPA /* -> /index.html 200 rewrite rule
│       ├── vite.config.ts          # Vite, Tailwind v4, PWA & /api dev proxy
│       └── .env.example
├── supabase/
│   ├── migrations/                 # 10 SQL schema, RLS & RPC migrations (20261203–20261211)
│   └── diagnostics/                # SQL preflight & RPC verification scripts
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

### Automated Integration Tests
The backend includes integration coverage in [apps/api/tests/commodity.integration.test.ts](./apps/api/tests/commodity.integration.test.ts) using the Node.js test runner (`tsx --test tests/*.test.ts`):
1. **Owner Commodity Lifecycle:** Creating, searching, renaming, deactivating/reactivating commodities, and rejecting case-insensitive duplicates.
2. **Admin Catalogue & Warehouse Assignment:** Creating commodities and assigning them to warehouses without creating duplicates.
3. **Employee RBAC Enforcement:** Verifying read-only catalogue access, assigned active warehouse restrictions, and rejection of unauthorized write/review calls.
4. **Unregistered Submissions & Cross-Business Isolation:** Testing employee unregistered commodity requests, tenant isolation across businesses, and atomic approval/rejection review workflows.

Run API type-checking and tests (ensure valid Supabase test environment configuration when running integration tests):
```bash
npm run typecheck --workspace=@dhaanyaos/api
npm test --workspace=@dhaanyaos/api
```

### Database Preflight & RPC Diagnostic Scripts
For verifying PostgreSQL schema constraints, immutability triggers, and RPC permissions inside Supabase SQL Editor, see [supabase/diagnostics](./supabase/diagnostics):
- `stock_ledger_preflight.sql`
- `stock_submission_rpc_test.sql`
- `stock_posting_rpc_test.sql`
- `stock_review_rpc_test.sql`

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
| **Stock Ledger & Overview** | `GET /api/stock/overview`, `GET /api/stock/warehouses/:warehouseId` | Role & Warehouse Scoped |
| **Stock Approvals** | `GET /api/stock-submissions`, `GET /api/stock-submissions/mine`, `GET /api/stock-submissions/:id`, `GET /api/stock-submissions/:id/reviews`, `POST /api/stock-submissions/:id/{approve,reject,restore}` | Employee Own / Owner-Admin Review |
| **Employee Stock RPCs** | `submit_stock_transaction`, `edit_stock_transaction_submission`, `withdraw_stock_transaction_submission` | Authenticated Employee (Supabase RPC) |

---

## 📄 9. License

This workspace is currently marked `"private": true` in [package.json](./package.json) with no standalone `LICENSE` file distributed in the repository. Contact the repository owner for licensing or reuse terms.
