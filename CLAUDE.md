# CLAUDE.md - SE100 Hệ Thống Quản Lý Dịch Vụ Thuê Xe Máy (Monorepo)

> **Project**: SE100 - Object-Oriented Software Engineering (UIT - VNUHCM)  
> **Business Domain**: Professional Motorcycle Rental & Tourism Guide System (inspired by **Motogo**)  
> **Architecture**: Monorepo with NestJS RESTful API, Next.js 14 App Router (Client & Admin), Supabase PostgreSQL, and Shared Types Library (@shared/types).  
> **Audience**: Foundational technical guidelines and operational instructions for **AI Coding Agents** (Claude Code, Anthropic assistants, etc.) to analyze, build, test, and maintain this codebase.

---

## 🏛 1. System Architecture & Monorepo Structure

### High-Level Architecture Flow

```mermaid
graph TD
    subgraph Frontend["Frontend Layer (Next.js 14 App Router)"]
        ClientWeb["Client Web (Port 3000)<br/>Clean Tech Minimalist / Motogo Style"]
        AdminWeb["Admin Portal (Port 3001)<br/>Modern Enterprise / Stepper Wizard"]
    end

    subgraph Shared["Shared Workspace Layer"]
        OpenAPI["API Contract (OpenAPI 3.0.3)<br/>Shared/api-contract/openapi.yaml"]
        SharedTypes["TypeScript Types (@shared/types)<br/>Shared/types/src/index.ts"]
    end

    subgraph Backend["Backend Layer (NestJS Port 5000)"]
        NestApp["NestJS RESTful API<br/>Swagger Docs: /api/docs"]
        CoreAuth["Core Auth & RBAC Guards"]
        RentalEngine["Rental Engine & 15m Lock"]
        TransferEngine["Transfer Engine & Capacity Guard"]
        CronScheduler["Background Cron Scheduler (60s)"]
    end

    subgraph Database["Database & Identity Layer"]
        SupaDB[("Supabase PostgreSQL<br/>12 Tables, RLS, Triggers")]
        SupaAuth["Supabase Auth (JWT)"]
    end

    ClientWeb -->|Import Types| SharedTypes
    AdminWeb -->|Import Types| SharedTypes
    NestApp -->|Import Types| SharedTypes

    ClientWeb -->|REST API Calls| NestApp
    AdminWeb -->|REST API Calls| NestApp

    NestApp -->|Verify JWT| SupaAuth
    NestApp -->|SQL Queries via Service Role| SupaDB
```

### Directory Structure

```text
SE100_DichVuThueXe/
├── Frontend/                    # User interface layer (Next.js 14, React 18, Tailwind CSS)
│   ├── client/                  # Customer Booking Web (Port 3000)
│   └── admin/                   # Field Operations & Admin Portal (Port 3001)
│
├── Backend/                     # RESTful API Backend (NestJS, TypeScript, Port 5000)
│   ├── src/
│   │   ├── core/                # Supabase Service Client, JWT Auth & RBAC Guards
│   │   ├── modules/             # 12 Independent Domain Business Modules
│   │   └── jobs/                # Background Cron Schedulers (60s sweep for unpaid bookings)
│   └── package.json
│
├── Database/                    # Relational Database (Supabase / PostgreSQL 15)
│   ├── Initial.sql              # Master DDL Schema 12 tables, Triggers, RLS Policies
│   └── migrations/              # Immutable migration history (001_initial_schema.sql, ...)
│
├── Shared/                      # Single Source of Truth
│   ├── api-contract/            # OpenAPI 3.0.3 specification (openapi.yaml)
│   └── types/                   # @shared/types library (Models, Enums, DTOs)
│
├── .agents/                     # Agent Customizations, Security Hooks & Skills
│   ├── hooks.json               # Security hook (strictly blocks reading .env files)
│   ├── scripts/                 # Security hook helper scripts
│   └── skills/                  # Built-in Agent skills (Ponytail YAGNI coding assistant)
│
├── .env.example                 # Environment variables blueprint
├── package.json                 # Monorepo root workspace configuration
└── pnpm-workspace.yaml          # pnpm workspace compatibility configuration
```

### Network Ports & Endpoints

| Service | Port | Base URL | Notes |
| :--- | :--- | :--- | :--- |
| **Backend REST API** | `5000` | `http://localhost:5000/api/v1` | Swagger Docs at `http://localhost:5000/api/docs` |
| **Client Web** | `3000` | `http://localhost:3000` | Customer Portal (Booking & Travel Guides) |
| **Admin Portal** | `3001` | `http://localhost:3001` | Station Operations & Management Dashboard |
| **Supabase PostgreSQL** | Cloud / Local | Configured via `.env` | Connected via `SupabaseService` (Service Role Key) |

---

## ⚡ 2. Common Development & Build Commands

All commands can be executed from the **repository root**:

### Setup & Installation
```bash
# 1. Install all dependencies across workspaces
npm install

# 2. Copy environment variables template
cp .env.example .env

# 3. MANDATORY: Build shared types library before starting any services
npm --prefix Shared/types run build
```

### Running Development Servers
```bash
# Run NestJS Backend in watch mode (auto-reload on changes)
npm run dev:backend

# Run Customer Web (Port 3000)
npm run dev:client

# Run Admin Portal (Port 3001)
npm run dev:admin

# Run all services concurrently (if configured)
npm run dev:all
```

### Building & Type Checking
```bash
# Build shared types package
npm --prefix Shared/types run build

# Build Backend
npm --prefix Backend run build

# Build Frontend Client
npm --prefix Frontend/client run build

# Build Frontend Admin
npm --prefix Frontend/admin run build

# Build entire monorepo
npm run build
```

### Unit Testing & Code Coverage
```bash
# Run NestJS Backend unit tests
npm run test:backend

# Run tests and generate code coverage report
npm run test:cov
```

### Linting & Formatting
```bash
# Lint all workspaces
npm run lint

# Backend-specific format & lint
npm --prefix Backend run format
npm --prefix Backend run lint

# Clean build artifacts
npm run clean
```

---

## 📦 3. Single Source of Truth: `@shared/types` & OpenAPI Contract

### ⚠️ Strict Rule: Zero Redundant Type Definitions
* **Never** manually redefine database entities, enums, or request DTOs inside `Frontend/` or `Backend/`.
* Always import directly from `@shared/types`:
  ```typescript
  import {
    RentalAgreement,
    CreateBookingDto,
    VehicleStatus,
    TransferOrder,
    BranchCapacityResponse,
  } from '@shared/types';
  ```
* Both `Frontend/client`, `Frontend/admin`, and `Backend` have TypeScript path aliases configured for `@shared/types`.

### 🔄 4-Step Schema Change Workflow (Preventing Schema Drift)
1. **Update Types**: Modify or add interface/enum in `Shared/types/src/index.ts`.
2. **Rebuild Types**: Run `npm --prefix Shared/types run build` to emit JavaScript and `.d.ts` declaration files.
3. **Update OpenAPI Spec**: Keep `Shared/api-contract/openapi.yaml` in sync (OpenAPI 3.0.3 schema and endpoints).
4. **Implement Code**: Update NestJS controllers/services and Next.js components accordingly.

---

## 🛠 4. Backend Conventions (NestJS)

### Architectural Guidelines
1. **Database Access via Supabase Client**:
   * Always access Supabase through `this.supabaseService.getClient()`.
   * The client uses `SUPABASE_SERVICE_ROLE_KEY` to perform server-side operations and bypass client RLS when necessary.
2. **DTO Validation**:
   * Input DTOs must use decorators from `class-validator` and `class-transformer`.
   * NestJS `ValidationPipe` is globally enabled with `{ whitelist: true, transform: true }`.
3. **Standard HTTP Exceptions**:
   * Entity not found: `throw new NotFoundException(...)` (404).
   * Invalid client input / constraint violation: `throw new BadRequestException(...)` (400).
   * Resource conflict (depot capacity exceeded, vehicle unavailable): `throw new ConflictException(...)` (409).
   * Missing or invalid token: `throw new UnauthorizedException(...)` (401).
   * Insufficient RBAC permission: `throw new ForbiddenException(...)` (403).
4. **Auth & RBAC**:
   * Decorate controller routes with `@Roles('ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER')`.
   * Access authenticated user details via `@CurrentUser()`.

---

## 📋 5. Domain Modules & Business Logic Specifications

The 12 business modules and cron jobs are structured across three key domains:

### Domain 1: Core Rental Engine & Fleet Rebalancing

* **Module `rental-agreements`**:
  * `[AGREEMENT-ALGO-01]` **Real-time Model Availability Algorithm**: Customers book by vehicle **model** (`model_id`), not by individual license plate. The algorithm computes available vehicles at the pickup branch minus overlapping active bookings in the `[pickup_at, return_at]` window.
  * `[AGREEMENT-01]` **Booking Creation & 15-Minute Deposit Lock**: New bookings start with `status = 'PENDING_DEPOSIT'` and `booking_expires_at = now() + 15 minutes`. The required deposit is strictly **30%** of total rental cost.
  * `[AGREEMENT-02]` **Physical Vehicle Assignment**: Assigned by station staff before vehicle handover matching the requested `model_id`, branch location, and `status = 'AVAILABLE'`.
  * `[AGREEMENT-03]` & `[AGREEMENT-04]`: Deposit confirmation (`CONFIRMED`) and booking cancellation (`CANCELLED`).

* **Module `transfer-orders`**:
  * `[TRANSFER-01]`: Create transfer orders to rebalance vehicle fleets between branches.
  * `[TRANSFER-02]` **Approval & Destination Capacity Guard**: Transfer approvals **must** query `checkBranchCapacity(to_branch_id, incoming_count)`. If `current_count + incoming_count > max_capacity`, strictly reject with `ConflictException`.
  * `[TRANSFER-03]` & `[TRANSFER-04]`: Dispatch (record departure ODO, vehicle status $\rightarrow$ `IN_TRANSIT`) and Arrival (record destination ODO, vehicle moves to destination branch and status $\rightarrow$ `AVAILABLE`).

### Domain 2: Field Operations, Cashflow & Automation

* **Module `operations`**:
  * `[OPERATIONS-01]` **Field Check-out (Handover)**: Verify agreement is `CONFIRMED`, record initial odometer, record 4 exterior inspection photos, verify bundled accessories (helmets, raincoats, phone mounts), set vehicle status to `RENTED`, agreement to `CHECKED_OUT`.
  * `[OPERATIONS-02]` **Field Check-in (Return)**: Record return odometer, calculate late return penalties if applicable, assess vehicle damage and calculate penalty fees (`penalty_amount`), transition agreement to `COMPLETED`. Database trigger automatically moves vehicle location to return branch and marks status as `CLEANING`.

* **Module `payments`**:
  * `[PAYMENT-01]`: Initialize payment transactions (deposit, balance, penalties, debts) across `CASH`, `BANK_TRANSFER`, and `VNPAY`.
  * `[PAYMENT-02]`: Generate secure VNPAY payment URLs with cryptographic **HMAC-SHA512** checksum.
  * `[PAYMENT-03]`: Process VNPAY IPN webhook callback, verify checksum signature integrity, and update transaction status.

* **Module `debts`**:
  * `[DEBT-01]` -> `[DEBT-04]` **Receivable Debt Management**: Track customer liability for vehicle damage, lost equipment, and traffic fines. Automatically flag customer as restricted (`is_restricted = true`) upon debt creation; automatically lift restriction when outstanding balance reaches 0.

* **Module `jobs/scheduler`**:
  * `[CRON-01]` **Background Cron Job (60s Sweep)**: Background scheduler sweeps every 60 seconds for agreements where `status = 'PENDING_DEPOSIT'` and `booking_expires_at < now()`, automatically transitioning them to `CANCELLED` to release inventory.

### Domain 3: Master Data, Infrastructure & Analytics

* **Module `core/auth`**:
  * `[AUTH-01]`, `[AUTH-02]`: Supabase JWT verification, user identity extraction, resolving between Staff (`ADMIN`, `MANAGER`, `STAFF` tied to `branch_id`) and Customer profiles.
  * `[GUARD-01]`, `[GUARD-02]`: `JwtAuthGuard` and `RolesGuard` enforcing role-based access control.

* **Master Data Modules**:
  * `branches`: Branch depot management, address, `max_capacity`, and `target_capacity_rate`.
  * `vehicle-models`: Model catalog categorized into 4 types (`SCOOTER`, `SEMI_AUTOMATIC`, `MANUAL_CLUTCH`, `ELECTRIC`), with `daily_rent_price`.
  * `vehicles`: Physical fleet with license plates, current `odometer`, compulsory insurance expiry dates, and lifecycle statuses.
  * `customers`: Customer KYC management (CCCD/Passport, driver's license), `checkEligibility` query for rental eligibility.
  * `staffs`: Staff directory tied to branch locations with hierarchical permissions.
  * `promotions`: Promotion voucher engine (% or fixed discount, minimum order value, usage limits).

* **Module `reports`**:
  * `[REPORT-01]`, `[REPORT-02]`: Management KPI dashboards, branch revenue breakdown, depot capacity occupancy rate, and real-time fleet utilization.

---

## 🎨 6. Frontend Conventions (Next.js 14 App Router)

### UI Design Systems

* **Client Web (`Frontend/client/`, Port 3000)**:
  * **Style**: Clean Tech Minimalist (inspired by Apple / Tesla).
  * **Color Palette**: `bg-white`, `bg-slate-50`, brand accent `indigo-600`, high-contrast text `text-slate-900`.
  * **Key Components**: Floating Booking Bar at Hero Section, Vehicle Catalog with transparent pricing, Blog / Travel Guide with embedded booking CTAs, KYC verification page for CCCD and driving license uploads.

* **Admin Portal (`Frontend/admin/`, Port 3001)**:
  * **Style**: Modern Enterprise Dashboard optimized for field counter workflows.
  * **Layout**: Fixed dark sidebar (`bg-slate-950`), light workspace (`bg-slate-100`).
  * **Status Badge Color Rules**:
    * 🟢 **Emerald (`bg-emerald-100 text-emerald-800`)**: Ready (`AVAILABLE`), Finished (`COMPLETED`).
    * 🟡 **Amber (`bg-amber-100 text-amber-800`)**: Pending (`PENDING`), Deposit Pending (`PENDING_DEPOSIT`), Cleaning (`CLEANING`).
    * 🔵 **Blue (`bg-blue-100 text-blue-800`)**: Active (`RENTED`), In Transit (`IN_TRANSIT`).
    * 🔴 **Rose (`bg-rose-100 text-rose-800`)**: Overdue Debt (`UNPAID`), Maintenance (`MAINTENANCE`), Restricted (`is_restricted`).
  * **Turnover Workflow**: Enforce a **4-Step Stepper Wizard** (1. Search Agreement $\rightarrow$ 2. Assign Vehicle & ODO $\rightarrow$ 3. Inspect 4 Photos & Accessories $\rightarrow$ 4. Sign Handover Agreement).

### Route Naming Conventions
* Use **kebab-case** for all route segments: `/my-rentals`, `/vehicle-models`.
* Dynamic route parameters use square brackets: `[id]`, `[slug]`.
* Resource-first nested routes: `/operations/checkout`, `/transfers/create`.

### API Communication via `apiClient`
* All REST calls use `apiClient<T>(endpoint, options)` located at `src/services/api-client.ts`.
* Automatically attaches Supabase JWT bearer token when the user is authenticated.
* Base API URL defaults to `http://localhost:5000/api/v1`.

---

## 🗄 7. Database & Supabase Conventions

### 12 Relational Tables
1. `branches`: Depots, `max_capacity`, `target_capacity_rate`.
2. `customers`: Customer profiles linked to Supabase Auth (`user_id`), CCCD/GPLX, `is_restricted`.
3. `staffs`: Station employees (`ADMIN`, `MANAGER`, `STAFF`) tied to `branch_id`.
4. `vehicle_models`: Motorcycle models (`SCOOTER`, `SEMI_AUTOMATIC`, `MANUAL_CLUTCH`, `ELECTRIC`), `daily_rent_price`.
5. `vehicles`: Physical fleet with license plates, `odometer`, insurance expiry, `status`.
6. `promotions`: Discount vouchers (% or fixed amount), minimum rental spend.
7. `rental_agreements`: Master rental contracts, 30% deposit, 15-minute lock (`booking_expires_at`).
8. `rental_agreement_items`: Assigned physical vehicles, checkout/checkin odometer, 4 inspection photos, penalties.
9. `receivable_debts`: Outstanding customer fines (damage, delay, lost equipment).
10. `payment_transactions`: Cash, Bank Transfer, VNPAY records (HMAC-SHA512).
11. `transfer_orders`: Fleet rebalancing between depots (`PENDING` $\rightarrow$ `COMPLETED`).
12. `transfer_order_items`: Specific vehicles transferred with departure and arrival odometers.

### Automated Database Triggers
* `update_updated_at_column`: Automatically keeps `updated_at = CURRENT_TIMESTAMP` before record updates.
* `trg_auto_update_vehicle_location`: When `rental_agreements.status` transitions to `COMPLETED`, automatically moves vehicles to `return_branch_id` and sets status to `CLEANING`.
* `trg_auto_update_vehicle_transfer`: When `transfer_orders.status` transitions to `COMPLETED`, automatically moves vehicles to `to_branch_id` and resets status to `AVAILABLE`.

### Row Level Security (RLS) Policies
* **Public Read**: Unauthenticated users can view active branches (`branches`), vehicle models (`vehicle_models`), available vehicles (`vehicles`), and active promotions (`promotions`).
* **Customer Isolation**: Customers can only query and mutate records linked to their authenticated `auth.uid() = user_id`.
* **Backend Bypass**: NestJS Backend utilizes `SUPABASE_SERVICE_ROLE_KEY` to administer all system operations safely.

### Immutable Migration Management
* Migration files live in `Database/migrations/` named as `[Sequence]_[Description].sql`.
* **Never modify existing migration files**. Any database schema modification must be created as a new sequential migration (`002_*.sql`, `003_*.sql`).

---

## 💡 8. AI Agent Operational & Coding Guidelines

All AI Coding Agents working in this repository must adhere to the following principles:

1. **🔒 SECURITY FIRST - STRICTLY DO NOT READ `.env`**:
   * An automated security hook (`.agents/hooks.json` & `.agents/scripts/prevent-env-read.js`) blocks any tool inspection of `.env` or sensitive secret files.
   * Always reference `.env.example` for environment variable names, descriptions, and formats.
2. **Embrace Ponytail / YAGNI (You Aren't Gonna Need It)**:
   * Implement the smallest, cleanest, most robust change that fully solves the task.
   * Do not write premature abstractions, unnecessary utility wrappers, or speculative code.
   * Reuse existing helpers, services, and `@shared/types` contracts.
3. **Strict TypeScript Standards**:
   * Avoid `any` whenever an existing type or DTO exists in `@shared/types`.
   * Enforce strict null-safety and accurate typings across NestJS DTOs and Next.js component props.
4. **Preserve Documentation & Comments**:
   * Always retain step-by-step TODO comment blocks and task identifiers (`[AGREEMENT-ALGO-01]`, `[TRANSFER-02]`, etc.) in service skeleton files.
5. **Agent Verification Routine**:
   * Always run `npm --prefix Shared/types run build` after altering types.
   * Test compilation using `npm run build` or the respective workspace build commands to ensure zero type errors before completing any task.
