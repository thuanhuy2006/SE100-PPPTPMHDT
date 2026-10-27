# CLAUDE.md - SE100 Hệ Thống Quản Lý Dịch Vụ Thuê Xe Máy

> **Project**: SE100 - Object-Oriented Software Engineering (UIT - VNUHCM)  
> **Model**: Motorcycle Rental & Tourism Guide System (inspired by **Motogo**)  
> **Architecture**: Monorepo with NestJS REST API, Next.js 14 App Router, and Supabase / PostgreSQL.

---

## 🏛 1. Monorepo Architecture & Directory Structure

```text
SE100_DichVuThueXe/
├── Backend/                     # RESTful API (NestJS, TypeScript, Port 5000)
│   ├── src/
│   │   ├── core/                # Supabase Service Client, Auth JWT & RBAC Guards
│   │   ├── modules/             # 12 Business Modules (Rental, Transfer, Fleet, Finance...)
│   │   └── jobs/                # Background Cron Schedulers (60s Auto-cancel sweep)
│   └── package.json
│
├── Frontend/
│   ├── client/                  # Customer Booking Web (Next.js 14, Port 3000)
│   │   └── src/app/             # Clean Tech Minimalist: Hero Booking, Catalog, KYC, Blog
│   └── admin/                   # Field Operations & Admin Portal (Next.js 14, Port 3001)
│       └── src/app/             # Modern Enterprise: 4-Step Stepper Wizard, Fleet, Transfers
│
├── Database/                    # Supabase PostgreSQL (12 Tables, RLS, DB Triggers)
│   ├── Initial.sql              # Master DDL Schema, Triggers, Functions & RLS Policies
│   └── migrations/              # Immutable SQL Migrations (001_initial_schema.sql, ...)
│
├── Shared/                      # Single Source of Truth
│   ├── api-contract/            # OpenAPI 3.0.3 specification (openapi.yaml)
│   └── types/                   # @shared/types package (Data Models, Enums, DTOs)
│
├── .agents/                     # Project Agent Customizations
│   ├── hooks.json               # Security hooks (Anti .env read protection)
│   ├── scripts/                 # Hook helper scripts (prevent-env-read.js)
│   └── skills/                  # Ponytail YAGNI coding assistant skills
│
├── .env.example                 # Environment variables blueprint
└── package.json                 # Monorepo root workspace configuration
```

---

## ⚡ 2. Common Development Commands

All commands can be executed from the **repository root**:

### 📦 Installation & Setup
```bash
# Install dependencies for all workspaces
npm install

# Copy environment variables template
cp .env.example .env

# REQUIRED: Build the shared TypeScript library before starting services
npm --prefix Shared/types run build
```

### 🚀 Running Development Servers
```bash
# Run all services concurrently (if configured)
npm run dev:all

# Run individual services:
npm run dev:backend              # NestJS API at http://localhost:5000 (Swagger: /api/docs)
npm run dev:client               # Customer Web at http://localhost:3000
npm run dev:admin                # Admin Portal at http://localhost:3001
```

### 🔨 Building & Type Checking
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

### 🧹 Linting & Formatting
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

## 📦 3. Single Source of Truth: `@shared/types` & OpenAPI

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

### 🔄 Schema Change Workflow
1. Update interface/enum in `Shared/types/src/index.ts`.
2. Run build: `npm --prefix Shared/types run build`.
3. Update OpenAPI spec in `Shared/api-contract/openapi.yaml`.
4. Implement changes in NestJS controllers/services and Next.js UI components.

---

## 🛠 4. Backend Conventions (NestJS)

### Key Architectural Guidelines
1. **Database Access**:
   * Always access Supabase through `this.supabaseService.getClient()`.
   * The client uses `SUPABASE_SERVICE_ROLE_KEY` to safely perform server-side operations and bypass client RLS when necessary.
2. **DTO Validation**:
   * Input DTOs must use `class-validator` and `class-transformer` decorators.
   * NestJS `ValidationPipe` is globally enabled with `{ whitelist: true, transform: true }`.
3. **HTTP Exception Handling**:
   * Record not found: `throw new NotFoundException('...')` (404).
   * Invalid client input / constraint violation: `throw new BadRequestException('...')` (400).
   * Resource conflict (depot capacity exceeded, vehicle unavailable): `throw new ConflictException('...')` (409).
   * Missing or invalid token: `throw new UnauthorizedException('...')` (401).
   * Insufficient RBAC permission: `throw new ForbiddenException('...')` (403).
4. **Auth & RBAC**:
   * Decorate controller routes with `@Roles('ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER')`.
   * Access authenticated user info via `@CurrentUser()`.

### Core Business Rules & Algorithms
* **15-Minute Booking Window (`[AGREEMENT-01]`, `[CRON-01]`)**:
  * New bookings are created with `status = 'PENDING_DEPOSIT'` and `booking_expires_at = now() + 15 minutes`.
  * Deposit is calculated as **30%** of total rental cost.
  * `SchedulerService` runs every **60s** to auto-cancel bookings whose 15-minute deposit window has lapsed.
* **Vehicle Availability Algorithm (`[AGREEMENT-ALGO-01]`)**:
  * Customers book by vehicle **model** (`model_id`), not by individual license plate.
  * Availability checks operational vehicles at the pickup branch minus overlapping active bookings in the `[pickup_at, return_at]` timeframe.
* **Depot Capacity Hard-Block (`[TRANSFER-02]`, `[BRANCH-03]`)**:
  * Vehicle transfer approvals **must** query `checkBranchCapacity(to_branch_id, transfer_count)`.
  * If `current_count + incoming_count > max_capacity`, strictly reject with `ConflictException`.
* **Field Turnover & Inspection (`[OPERATIONS-01]`, `[OPERATIONS-02]`)**:
  * **Check-out**: Verify agreement is `CONFIRMED`, record initial odometer, inspect 4-angle exterior photos and accessories, set vehicle status to `RENTED`.
  * **Check-in**: Record return odometer, calculate late return penalties and damage assessments, transition agreement to `COMPLETED`.

---

## 🎨 5. Frontend Conventions (Next.js 14 App Router)

### UI Design Systems
* **Client Web (`Frontend/client/`, Port 3000)**:
  * **Style**: Clean Tech Minimalist (inspired by Apple / Tesla).
  * **Colors**: `bg-white`, `bg-slate-50`, brand accent `indigo-600`, text `text-slate-900`.
  * **Key Components**: Floating Booking Bar, Vehicle Catalog, Transparent Pricing, Blog / Travel Guide with embedded booking call-to-actions, KYC upload page.
* **Admin Portal (`Frontend/admin/`, Port 3001)**:
  * **Style**: Modern Enterprise Dashboard.
  * **Colors**: Dark fixed sidebar (`bg-slate-950`), light content area (`bg-slate-100`).
  * **Status Indicators**:
    * 🟢 Ready / Finished: `bg-emerald-100 text-emerald-800` (`AVAILABLE`, `COMPLETED`).
    * 🟡 Pending / Processing: `bg-amber-100 text-amber-800` (`PENDING`, `PENDING_DEPOSIT`, `CLEANING`).
    * 🔵 Active / In Motion: `bg-blue-100 text-blue-800` (`RENTED`, `IN_TRANSIT`).
    * 🔴 Alert / Fault: `bg-rose-100 text-rose-800` (`UNPAID`, `MAINTENANCE`, `is_restricted`).
  * **Operations Flow**: Use a **4-Step Stepper Wizard** (1. Search Agreement $\rightarrow$ 2. Assign Vehicle & ODO $\rightarrow$ 3. Inspect Photos & Accessories $\rightarrow$ 4. Sign Handover).

### Routing Conventions
* Use **kebab-case** for all route segments: `/my-rentals`, `/vehicle-models`.
* Dynamic route parameters use square brackets: `[id]`, `[slug]`.
* Resource-first nested routes: `/operations/checkout`, `/transfers/create`.

### API Communication
* Use `apiClient<T>(endpoint, options)` located at `src/services/api-client.ts`.
* Attach Supabase JWT bearer token when the user is signed in.
* Base API URL defaults to `http://localhost:5000/api/v1`.

---

## 🗄 6. Database & Supabase Conventions

### 12 Core Tables
1. `branches`: Depots, `max_capacity`, `target_capacity_rate`.
2. `customers`: Customer profiles linked to Supabase Auth (`user_id`), CCCD/GPLX, `is_restricted`.
3. `staffs`: Station employees (`ADMIN`, `MANAGER`, `STAFF`) tied to `branch_id`.
4. `vehicle_models`: Motorcycle models (Scooter, Semi-auto, Manual, Electric), `daily_rent_price`.
5. `vehicles`: Physical fleet with license plates, `odometer`, insurance expiry, `status`.
6. `promotions`: Discount codes (% or fixed amount).
7. `rental_agreements`: Master rental contracts, 30% deposit, 15-minute lock (`booking_expires_at`).
8. `rental_agreement_items`: Assigned physical vehicles, checkout/checkin odometer, 4-angle photos, penalties.
9. `receivable_debts`: Outstanding customer fines (damage, delay, lost equipment).
10. `payment_transactions`: Cash, Bank Transfer, VNPAY records (HMAC-SHA512).
11. `transfer_orders`: Fleet rebalancing between depots (`PENDING` $\rightarrow$ `COMPLETED`).
12. `transfer_order_items`: Specific vehicles transferred with departure and arrival odometers.

### Automated Database Triggers
* `trg_auto_update_vehicle_location`: When `rental_agreements.status` transitions to `COMPLETED`, automatically moves vehicles to `return_branch_id` and sets status to `CLEANING`.
* `trg_auto_update_vehicle_transfer`: When `transfer_orders.status` transitions to `COMPLETED`, automatically moves vehicles to `to_branch_id` and resets status to `AVAILABLE`.
* `update_updated_at_column`: Automatically keeps `updated_at` timestamps accurate.

### Migration Management Rule
* **Migrations are immutable**: Never alter an existing migration file in `Database/migrations/`.
* Add new migrations sequentially: `002_*.sql`, `003_*.sql`.
* Apply migrations via the Supabase Dashboard SQL Editor.

---

## 👥 7. Team Task Allocation & Ownership Reference

Refer to these module responsibilities when generating or updating code:

| Member | Primary Focus | Modules & Task IDs |
| :--- | :--- | :--- |
| **THUẬN** | **Core Business & Algorithms** | • `rental-agreements`: `[AGREEMENT-ALGO-01]` (Availability algorithm), `[AGREEMENT-01]` (15m booking lock), `[AGREEMENT-02]` (Physical vehicle assignment)<br>• `transfer-orders`: `[TRANSFER-01]` to `[TRANSFER-04]` (Rebalancing with destination capacity guard) |
| **TRẠNG** | **Field Operations, Cashflow & Automation** | • `operations`: `[OPERATIONS-01]` (Check-out 4 photos), `[OPERATIONS-02]` (Check-in damage assessment)<br>• `payments`: `[PAYMENT-01]` to `[PAYMENT-03]` (VNPAY HMAC-SHA512, Webhook)<br>• `debts`: `[DEBT-01]` to `[DEBT-04]` (Fines & customer restriction)<br>• `jobs/scheduler`: `[CRON-01]` (60s sweep for unpaid bookings) |
| **SANG** | **Infrastructure, Master Data & Analytics** | • `core/auth`: `[AUTH-01]`, `[AUTH-02]`, RBAC Guards<br>• Master Data: `branches`, `vehicle-models`, `vehicles`, `customers`, `staffs`, `promotions`<br>• `reports`: `[REPORT-01]`, `[REPORT-02]` (Dashboard KPIs & branch revenue breakdown) |

---

## 💡 8. Coding & Security Guidelines

* **🔒 Security & Environment Variables**:
  * **Strictly DO NOT read `.env` or sensitive `.env.*` files!**
  * An automated security hook (`.agents/hooks.json`) blocks any tool attempts to inspect `.env`.
  * Always use `.env.example` as reference for environment variable names and types.
* **Embrace Ponytail / YAGNI**:
  * Write the minimal, cleanest code that fully solves the task.
  * Do not create unnecessary wrappers, helper abstractions, or speculative "for later" features.
  * Reuse existing utilities and `@shared/types` contracts.
* **Preserve Documentation & Comments**:
  * Keep the step-by-step TODO comment blocks in service files (`[AGREEMENT-ALGO-01]`, etc.) intact when implementing methods.
* **Strict TypeScript**:
  * Avoid `any` whenever an existing type exists in `@shared/types`.
  * Ensure strict null checks and proper typing across NestJS DTOs and Next.js component props.
