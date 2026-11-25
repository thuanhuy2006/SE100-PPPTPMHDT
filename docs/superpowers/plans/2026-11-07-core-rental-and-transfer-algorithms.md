# Core Rental Agreements & Transfer Orders Algorithms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the complete core rental booking, schedule-based model availability & expected-location algorithm, 2025 driver-license eligibility rules, walk-in/modify/extend/cancel/swap/overdue flows, and inter-branch truck transfer rebalancing with source-shortage and destination-capacity guards.

**Architecture:** Extend the PostgreSQL schema via an immutable migration (`002_core_algorithms_and_report_alignment.sql`) and synchronize `@shared/types` + `openapi.yaml` as the single source of truth. Implement pure, deterministic scheduling/pricing/eligibility domain algorithms backed by Supabase service queries inside `RentalAgreementsService` and `TransferOrdersService`, with automatic fallback if peer services (`CustomersService`, `PromotionsService`, `BranchesService`) throw `NotImplementedException`.

**Tech Stack:** NestJS 10, TypeScript 5.4, Supabase (`@supabase/supabase-js` v2), `class-validator`, `class-transformer`, OpenAPI 3.0.3, Node.js built-in test runner (`node:test` + `node:assert/strict` via `ts-node`).

**Spec:** `docs/superpowers/specs/2026-11-07-core-rental-and-transfer-spec.md`

## Global Constraints

- **Single Source of Truth (`@shared/types`)**: Never redefine database entities, enums, or shared DTO interfaces in `Backend/`; import from `@shared/types` and run `npm --prefix Shared/types run build` after any update.
- **Immutable Migrations**: Do not edit `Database/Initial.sql` or `Database/migrations/001_initial_schema.sql`; place all schema changes in `Database/migrations/002_core_algorithms_and_report_alignment.sql`.
- **Peer Module Isolation**: Do not modify files assigned to Sang (`customers.service.ts`, `promotions.service.ts`, `branches.service.ts`) or Trạng (`operations.service.ts`, `payments.service.ts`, `debts.service.ts`, `scheduler.service.ts`). Catch `NotImplementedException` when calling injected peer services and fall back to internal Supabase queries.
- **Preserve Architecture Markers**: Keep existing `TODO [AGREEMENT-*]` and `TODO [TRANSFER-*]` docblock identifiers intact above implemented methods.
- **Strict HTTP Exceptions**: Use `NotFoundException` (404), `BadRequestException` (400), `ConflictException` (409), `UnauthorizedException` (401), `ForbiddenException` (403).
- **Security Hook Compliance**: Never read `.env` files.

## Review Focus

1. **One-way unassigned booking draining source branch supply**: An unassigned booking (`vehicle_id IS NULL`) picking up at Branch A on Day 1 and returning at Branch B on Day 2 (`return_branch_id !== pickup_branch_id`) must reduce Branch A's available slots for a query on `[Day 5, Day 6]`, whereas a round-trip unassigned booking (`return_branch_id === pickup_branch_id`) returning on Day 2 (with 1 buffer day) frees the slot by Day 4.
2. **Self-overlap during booking modification (`modifyBooking`)**: Modifying dates or models on an existing `CONFIRMED` booking must exclude `agreement_id` from the overlapping demand count so a customer does not block their own modification when the branch has `remainingSlots === 0`.
3. **Deposit retention when modified booking price decreases**: If a customer already paid a `150,000 VND` deposit (`payment_status = 'DEPOSITED'`) and modifies the booking so the new total net rental is `400,000 VND` (where 30% would be `120,000 VND`), `deposit_amount` must remain `150,000 VND`, `additional_deposit_required` must be `0`, and `remaining_amount` must be `250,000 VND`.
4. **2025 Driver License Class A1 boundary (`2025-01-01` & `125cc` / `175cc`)**: A customer with `license_class = 'A1'` issued on `2024-12-31` can book a `155cc` model (`< 175cc`), whereas a customer with `license_class = 'A1'` issued on `2025-01-01` attempting to book the same `155cc` model (`> 125cc`) must be rejected with `BadRequestException`.
5. **Damaged vehicle during truck transfer receipt**: When receiving a transfer order at `to_branch_id`, any item flagged with `is_damaged = true` must set `vehicles.status = 'MAINTENANCE'` and `transfer_order_items.status = 'DAMAGED'` (and the DB trigger `fn_auto_update_vehicle_on_transfer_completed` must only set `status = 'AVAILABLE'` for items with `status = 'RECEIVED'`).

---

### Task 1: Database Migration (`002_core_algorithms_and_report_alignment.sql`), `@shared/types`, and OpenAPI Contract

**Files:**
- Create: `Database/migrations/002_core_algorithms_and_report_alignment.sql`
- Modify: `Shared/types/src/index.ts:35-575`
- Modify: `Shared/api-contract/openapi.yaml:615-1126`

**Interfaces:**
- Consumes: Existing schema in `Database/migrations/001_initial_schema.sql`
- Produces:
  - SQL migration adding report-aligned columns, constraints, and updated `fn_auto_update_vehicle_on_transfer_completed` trigger function
  - Exported TypeScript types in `@shared/types`:
    - `LicenseClass = 'A1' | 'A' | 'A2' | 'INTERNATIONAL'`
    - `RentalChannel = 'ONLINE' | 'WALK_IN'`
    - `CancelReason = 'CUSTOMER_CANCELLED' | 'NO_SHOW' | 'PAYMENT_FAILED' | 'CUSTOMER_FAULT' | 'COMPANY_FAULT'`
    - `AgreementStatus` (adds `'INCIDENT_PROCESSING'`), `VehicleStatus` (adds `'LOST'`)
    - `AvailabilityCheckResponse` (adds `physicalSupply?: number`, `unassignedDemand?: number`, `alternatives?: { alternativeModels: any[]; alternativeBranches: any[] }`)
    - `ModifyBookingDto`, `ExtendRentalDto`, `SwapVehicleDto`, `CancelBookingDto`, `BranchAlertItem`
    - Updated `CreateBookingDto` (adds optional `rental_channel?: RentalChannel`, `immediate_checkout?: boolean`, `buffer_days?: number`, `BookingItemDto.vehicle_id?: string`)
    - Updated `CreateTransferOrderDto` (adds optional `truck_license_plate?: string`, `driver_name?: string`, `driver_phone?: string`, `expected_departure_at?: string`, `expected_arrival_at?: string`)
    - Updated `ReceiveTransferItemDto` (adds optional `is_damaged?: boolean`, `condition_note?: string`)

- [ ] **Step 1: Create `Database/migrations/002_core_algorithms_and_report_alignment.sql`**

Write idempotent `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` statements for `customers`, `vehicles`, `promotions`, `rental_agreements`, `transfer_orders`, and `transfer_order_items` as specified in Section 1 of the Spec, update the status `CHECK` constraints on `vehicles` (adding `'LOST'`), `rental_agreements` (adding `'INCIDENT_PROCESSING'`), and `transfer_order_items` (adding `'DAMAGED'`, `'MISSING'`), and replace `fn_auto_update_vehicle_on_transfer_completed()` so that when `transfer_orders.status = 'COMPLETED'`, vehicles with `transfer_order_items.status = 'DAMAGED'` become `'MAINTENANCE'` while `'RECEIVED'` become `'AVAILABLE'`.

- [ ] **Step 2: Update `Shared/types/src/index.ts` and build `@shared/types`**

Add the new types, fields, and DTO interfaces (`LicenseClass`, `RentalChannel`, `CancelReason`, `ModifyBookingDto`, `ExtendRentalDto`, `SwapVehicleDto`, `CancelBookingDto`, `BranchAlertItem`, plus optional fields on `Customer`, `Vehicle`, `Promotion`, `RentalAgreement`, `CreateBookingDto`, `AvailabilityCheckResponse`, `TransferOrder`, `CreateTransferOrderDto`, `ReceiveTransferItemDto`).

- [ ] **Step 3: Build `@shared/types` and verify zero TypeScript errors**

Run: `npm --prefix Shared/types run build`
Expected: Exit code 0, `Shared/types/dist/index.d.ts` updated.

- [ ] **Step 4: Sync `Shared/api-contract/openapi.yaml`**

Add the new endpoints (`/rental-agreements/{id}/modify`, `/rental-agreements/{id}/extend`, `/rental-agreements/{id}/swap-vehicle`, `/rental-agreements/evaluate-overdue`, `/transfer-orders/alerts`) and updated schema properties in `Shared/api-contract/openapi.yaml`.

- [ ] **Step 5: Commit**

```bash
git add Database/migrations/002_core_algorithms_and_report_alignment.sql Shared/types Shared/api-contract/openapi.yaml
git commit -m "feat(shared,db): add migration 002 and shared types for report phase 1 algorithms"
```

---

### Task 2: Pure Domain Engine for Schedule Availability, 2025 License Eligibility & Best Promotion Calculation

**Files:**
- Create: `Backend/src/modules/rental-agreements/rental-domain.engine.ts`
- Test: `Backend/src/modules/rental-agreements/rental-domain.engine.spec.ts`

**Interfaces:**
- Consumes: Types from `@shared/types`
- Produces (in `Backend/src/modules/rental-agreements/rental-domain.engine.ts`):
  - `export interface ScheduleInterval { vehicle_id: string; start_at: string; end_at: string; from_branch_id: string; to_branch_id: string; source: 'AGREEMENT' | 'TRANSFER' | 'MAINTENANCE'; }`
  - `export interface UnassignedBookingDemand { agreement_id: string; model_id: string; pickup_branch_id: string; return_branch_id: string; expected_pickup_at: string; expected_return_at: string; buffer_days: number; }`
  - `export function computeExpectedVehicleBranch(vehicle: { vehicle_id: string; current_branch_id: string; status: string }, intervals: ScheduleInterval[], targetPickupIso: string, bufferDays: number): { availableForWindow: boolean; expectedBranchId: string | null }`
  - `export function calculateModelSlotAvailability(params: { branchId: string; modelId: string; pickupAt: string; returnAt: string; requestedQuantity: number; bufferDays: number; vehicles: any[]; intervals: ScheduleInterval[]; unassignedDemands: UnassignedBookingDemand[] }): { available: boolean; remainingSlots: number; physicalSupply: number; unassignedDemand: number; candidateVehicleIds: string[] }`
  - `export function validateCustomerLegalAndLicenseEligibility(params: { customer: any; unpaidDebts: any[]; models: any[]; pickupAt: string; returnAt: string }): { eligible: boolean; reason?: string }`
  - `export function selectBestPromotion(params: { promotions: any[]; totalRentalAmount: number; rentalDays: number; branchId: string; modelIds: string[]; requestedCode?: string; nowIso?: string }): { promotion_id: string | null; code: string | null; discount_amount: number; final_amount: number }`
  - `export function computeModificationDeposit(params: { oldNetAmount: number; newNetAmount: number; paidDeposit: number; depositRate?: number }): { deposit_amount: number; additional_deposit_required: number; remaining_amount: number }`

- [ ] **Step 1: Write the failing unit tests in `Backend/src/modules/rental-agreements/rental-domain.engine.spec.ts`**

```typescript
import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  calculateModelSlotAvailability,
  validateCustomerLegalAndLicenseEligibility,
  selectBestPromotion,
  computeModificationDeposit,
} from './rental-domain.engine';

describe('rental-domain.engine', () => {
  it('computes expected vehicle branch from prior one-way rental and enforces buffer days', () => {
    const vehicles = [
      { vehicle_id: 'v1', model_id: 'm1', current_branch_id: 'bA', status: 'AVAILABLE', odometer: 1000, last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31' },
      { vehicle_id: 'v2', model_id: 'm1', current_branch_id: 'bB', status: 'RENTED', odometer: 1200, last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31' },
    ];
    // v2 is currently at bB but has a schedule returning to bA on Nov 3 (with 1 buffer day -> ready Nov 5)
    const intervals = [
      { vehicle_id: 'v2', start_at: '2026-11-01T08:00:00Z', end_at: '2026-11-03T18:00:00Z', from_branch_id: 'bB', to_branch_id: 'bA', source: 'AGREEMENT' as const },
    ];
    const resReady = calculateModelSlotAvailability({
      branchId: 'bA',
      modelId: 'm1',
      pickupAt: '2026-11-05T08:00:00Z',
      returnAt: '2026-11-07T18:00:00Z',
      requestedQuantity: 2,
      bufferDays: 1,
      vehicles,
      intervals,
      unassignedDemands: [],
    });
    assert.equal(resReady.physicalSupply, 2);
    assert.equal(resReady.remainingSlots, 2);
    assert.equal(resReady.available, true);

    // Querying Nov 4 (violates 1-day buffer after Nov 3 18:00Z for v2) -> only v1 is ready
    const resBufferBlocked = calculateModelSlotAvailability({
      branchId: 'bA',
      modelId: 'm1',
      pickupAt: '2026-11-04T08:00:00Z',
      returnAt: '2026-11-06T18:00:00Z',
      requestedQuantity: 2,
      bufferDays: 1,
      vehicles,
      intervals,
      unassignedDemands: [],
    });
    assert.equal(resBufferBlocked.remainingSlots, 1);
    assert.equal(resBufferBlocked.available, false);
  });

  it('deducts prior one-way unassigned booking from source branch but not round-trip unassigned booking after buffer', () => {
    const vehicles = [
      { vehicle_id: 'v1', model_id: 'm1', current_branch_id: 'bA', status: 'AVAILABLE', odometer: 500, last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31' },
      { vehicle_id: 'v2', model_id: 'm1', current_branch_id: 'bA', status: 'AVAILABLE', odometer: 500, last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31' },
    ];
    const unassignedDemands = [
      // One-way unassigned booking leaving bA -> bB on Nov 1..Nov 2 (drains 1 vehicle from bA!)
      { agreement_id: 'ag-oneway', model_id: 'm1', pickup_branch_id: 'bA', return_branch_id: 'bB', expected_pickup_at: '2026-11-01T08:00:00Z', expected_return_at: '2026-11-02T18:00:00Z', buffer_days: 1 },
      // Round-trip unassigned booking bA -> bA on Nov 1..Nov 2 (returns to bA, ready after 1 buffer day)
      { agreement_id: 'ag-round', model_id: 'm1', pickup_branch_id: 'bA', return_branch_id: 'bA', expected_pickup_at: '2026-11-01T08:00:00Z', expected_return_at: '2026-11-02T18:00:00Z', buffer_days: 1 },
    ];
    const res = calculateModelSlotAvailability({
      branchId: 'bA',
      modelId: 'm1',
      pickupAt: '2026-11-05T08:00:00Z',
      returnAt: '2026-11-06T18:00:00Z',
      requestedQuantity: 2,
      bufferDays: 1,
      vehicles,
      intervals: [],
      unassignedDemands,
    });
    assert.equal(res.physicalSupply, 2);
    assert.equal(res.unassignedDemand, 1);
    assert.equal(res.remainingSlots, 1);
  });

  it('enforces 2025 driver license A1 displacement rules (2024-12-31 allows 155cc, 2025-01-01 blocks 155cc)', () => {
    const model155 = [{ model_name: 'Exciter 155', displacement: 155, vehicle_type: 'MANUAL_CLUTCH' }];
    const pre2025 = validateCustomerLegalAndLicenseEligibility({
      customer: { is_restricted: false, date_of_birth: '2000-01-01', license_number: '790123', license_class: 'A1', license_issue_date: '2024-12-31', license_expiry_date: '2030-01-01' },
      unpaidDebts: [],
      models: model155,
      pickupAt: '2026-11-10T08:00:00Z',
      returnAt: '2026-11-12T18:00:00Z',
    });
    assert.equal(pre2025.eligible, true);

    const post2025 = validateCustomerLegalAndLicenseEligibility({
      customer: { is_restricted: false, date_of_birth: '2000-01-01', license_number: '790124', license_class: 'A1', license_issue_date: '2025-01-01', license_expiry_date: '2030-01-01' },
      unpaidDebts: [],
      models: model155,
      pickupAt: '2026-11-10T08:00:00Z',
      returnAt: '2026-11-12T18:00:00Z',
    });
    assert.equal(post2025.eligible, false);
    assert.match(post2025.reason || '', /125/);
  });

  it('auto-selects highest discount promotion and retains deposit when modification price decreases', () => {
    const best = selectBestPromotion({
      promotions: [
        { promotion_id: 'p1', code: 'FIXED50K', discount_type: 'FIXED_AMOUNT', discount_value: 50000, min_rental_amount: 200000, status: 'ACTIVE', start_date: '2026-11-01', end_date: '2026-11-30', used_count: 0 },
        { promotion_id: 'p2', code: 'PERC20', discount_type: 'PERCENTAGE', discount_value: 20, max_discount_amount: 120000, min_rental_amount: 200000, status: 'ACTIVE', start_date: '2026-11-01', end_date: '2026-11-30', used_count: 0 },
      ],
      totalRentalAmount: 500000,
      rentalDays: 2,
      branchId: 'bA',
      modelIds: ['m1'],
      nowIso: '2026-11-07T00:00:00Z',
    });
    assert.equal(best.promotion_id, 'p2');
    assert.equal(best.discount_amount, 100000);

    const modDecrease = computeModificationDeposit({
      oldNetAmount: 500000,
      newNetAmount: 400000,
      paidDeposit: 150000,
      depositRate: 0.3,
    });
    assert.equal(modDecrease.deposit_amount, 150000);
    assert.equal(modDecrease.additional_deposit_required, 0);
    assert.equal(modDecrease.remaining_amount, 250000);
  });
});
```

- [ ] **Step 2: Run the unit tests to verify they fail**

Run: `npx --prefix Backend ts-node -r tsconfig-paths/register --test Backend/src/modules/rental-agreements/rental-domain.engine.spec.ts`
Expected: FAIL (`Cannot find module './rental-domain.engine'`).

- [ ] **Step 3: Implement `Backend/src/modules/rental-agreements/rental-domain.engine.ts`**

Implement the 5 pure functions (`computeExpectedVehicleBranch`, `calculateModelSlotAvailability`, `validateCustomerLegalAndLicenseEligibility`, `selectBestPromotion`, `computeModificationDeposit`) following Section 2.1–2.4 of the Spec. Ensure buffer days are converted to milliseconds (`bufferDays * 86_400_000`) around each busy interval `[start_at - bufferMs, end_at + bufferMs]`.

- [ ] **Step 4: Run the unit tests to verify they pass**

Run: `npx --prefix Backend ts-node -r tsconfig-paths/register --test Backend/src/modules/rental-agreements/rental-domain.engine.spec.ts`
Expected: PASS (4/4 tests passing).

- [ ] **Step 5: Commit**

```bash
git add Backend/src/modules/rental-agreements/rental-domain.engine.ts Backend/src/modules/rental-agreements/rental-domain.engine.spec.ts
git commit -m "feat(rental-agreements): implement pure schedule availability, 2025 license, and pricing domain engine"
```

---

### Task 3: Full Implementation of `RentalAgreementsService` & `RentalAgreementsController`

**Files:**
- Create: `Backend/src/modules/rental-agreements/dto/modify-booking.dto.ts`
- Create: `Backend/src/modules/rental-agreements/dto/extend-rental.dto.ts`
- Create: `Backend/src/modules/rental-agreements/dto/swap-vehicle.dto.ts`
- Modify: `Backend/src/modules/rental-agreements/dto/create-booking.dto.ts:15-74`
- Modify: `Backend/src/modules/rental-agreements/dto/query-agreement.dto.ts:20-35`
- Modify: `Backend/src/modules/rental-agreements/rental-agreements.service.ts:28-242`
- Modify: `Backend/src/modules/rental-agreements/rental-agreements.controller.ts:13-77`
- Test: `Backend/src/modules/rental-agreements/rental-agreements.service.spec.ts`

**Interfaces:**
- Consumes: `rental-domain.engine.ts` functions from Task 2, `SupabaseService`
- Produces (on `RentalAgreementsService`):
  - `checkModelAvailability(branchId: string, modelId: string, pickupAt: string, returnAt: string, requestedQuantity?: number, options?: { excludeAgreementId?: string; bufferDays?: number; includeAlternatives?: boolean })`
  - `createBooking(dto: CreateBookingDto)` (supports both `ONLINE` 15m lock + 30% deposit and `WALK_IN` immediate checkout without 15m lock)
  - `modifyBooking(agreementId: string, dto: ModifyBookingDto)`
  - `assignPhysicalVehicle(dto: AssignVehicleDto)`
  - `swapVehicle(agreementId: string, dto: SwapVehicleDto)`
  - `extendRental(agreementId: string, dto: ExtendRentalDto)`
  - `confirmDeposit(agreementId: string, transactionId?: string)`
  - `confirmRentalPayment(agreementId: string, amount: number, transactionId?: string)`
  - `cancelBooking(agreementId: string, reason?: string, cancelReasonType?: CancelReason)`
  - `evaluateOverdueAndIncidents(options?: { standardReturnHour?: number; graceHours?: number; lostThresholdHours?: number })`
  - `findAll(query: QueryAgreementDto)`
  - `findOne(agreementId: string)`

- [ ] **Step 1: Write the failing service tests in `Backend/src/modules/rental-agreements/rental-agreements.service.spec.ts`**

Write tests using a mock `SupabaseService` covering:
1. `checkModelAvailability` returning alternative models and alternative branches when requested quantity exceeds available slots.
2. `createBooking` in `ONLINE` mode (sets `status = 'PENDING_DEPOSIT'`, 30% deposit, 15m `booking_expires_at`, auto-picks best holiday promotion when `promotion_code` is omitted) and `WALK_IN` mode with `immediate_checkout = true` (sets `status = 'CONFIRMED'`, `deposit_amount = 0`, `booking_expires_at = null`).
3. `modifyBooking` excluding its own `agreement_id` from demand calculation and keeping `deposit_amount` unchanged when total rental decreases.
4. `extendRental` blocking extension with `ConflictException` when the assigned vehicle's insurance expires before `new_expected_return_at` or `odometer >= last_maintenance_odo + maintenance_interval_km`, and returning `shortageWarning: true` when extending causes a slot shortage for upcoming bookings.
5. `cancelBooking` computing `refund_amount = deposit_amount` for `CUSTOMER_CANCELLED` / `COMPANY_FAULT` and `refund_amount = 0` for `NO_SHOW` / `CUSTOMER_FAULT`.
6. `swapVehicle` allowing replacement with a same-or-higher daily price model while keeping the item's `daily_price` unchanged.
7. `evaluateOverdueAndIncidents` flagging `is_overdue = true` after 20:00 + grace hours and transitioning >24h overdue agreements to `INCIDENT_PROCESSING` with vehicle status `LOST`.

- [ ] **Step 2: Run the service tests to verify they fail**

Run: `npx --prefix Backend ts-node -r tsconfig-paths/register --test Backend/src/modules/rental-agreements/rental-agreements.service.spec.ts`
Expected: FAIL (`NotImplementedException` / missing methods).

- [ ] **Step 3: Create the DTO files (`modify-booking.dto.ts`, `extend-rental.dto.ts`, `swap-vehicle.dto.ts`) and update `create-booking.dto.ts` & `query-agreement.dto.ts`**

Add `class-validator` decorators (`@IsUUID()`, `@IsDateString()`, `@IsOptional()`, `@IsIn()`, `@IsBoolean()`) matching the types in `@shared/types`.

- [ ] **Step 4: Implement `RentalAgreementsService` and expose new routes in `RentalAgreementsController`**

Implement all methods in `Backend/src/modules/rental-agreements/rental-agreements.service.ts` using `this.supabaseService.getClient()` and the pure functions from `rental-domain.engine.ts`. Wrap calls to `this.customersService.checkEligibility` and `this.promotionsService.validateAndCalculate` / `incrementUsage` in `try/catch` blocks that fall back to internal Supabase queries when `NotImplementedException` is thrown. Add `PUT :id/modify`, `PUT :id/extend`, `POST :id/swap-vehicle`, and `POST evaluate-overdue` endpoints to `RentalAgreementsController`.

- [ ] **Step 5: Run the service tests to verify they pass**

Run: `npx --prefix Backend ts-node -r tsconfig-paths/register --test Backend/src/modules/rental-agreements/rental-agreements.service.spec.ts`
Expected: PASS (all 7 test suites passing).

- [ ] **Step 6: Commit**

```bash
git add Backend/src/modules/rental-agreements
git commit -m "feat(rental-agreements): implement full booking lifecycle, walk-in, modify, extend, swap, and overdue handling"
```

---

### Task 4: Full Implementation of `TransferOrdersService` & `TransferOrdersController`

**Files:**
- Modify: `Backend/src/modules/transfer-orders/dto/create-transfer-order.dto.ts:1-26`
- Modify: `Backend/src/modules/transfer-orders/dto/receive-transfer.dto.ts:1-24`
- Modify: `Backend/src/modules/transfer-orders/transfer-orders.service.ts:26-182`
- Modify: `Backend/src/modules/transfer-orders/transfer-orders.controller.ts:15-80`
- Modify: `Backend/src/modules/transfer-orders/transfer-orders.module.ts`
- Test: `Backend/src/modules/transfer-orders/transfer-orders.service.spec.ts`

**Interfaces:**
- Consumes: `RentalAgreementsService.checkModelAvailability` (or `rental-domain.engine.ts`), `BranchesService.checkBranchCapacity` (with internal fallback), `SupabaseService`
- Produces (on `TransferOrdersService`):
  - `getBranchBalancingAlerts(): Promise<BranchAlertItem[]>`
  - `createTransferOrder(dto: CreateTransferOrderDto, staffId: string)`
  - `approveTransferOrder(transferOrderId: string, approverStaffId: string)`
  - `dispatchTransfer(transferOrderId: string, dto: DispatchTransferOrderDto)`
  - `receiveTransfer(transferOrderId: string, dto: ReceiveTransferOrderDto)`
  - `cancelTransferOrder(transferOrderId: string, reason?: string)`
  - `findAll(filters?: { fromBranchId?: string; toBranchId?: string; status?: string })`
  - `findOne(transferOrderId: string)`

- [ ] **Step 1: Write the failing unit tests in `Backend/src/modules/transfer-orders/transfer-orders.service.spec.ts`**

Write tests covering:
1. `createTransferOrder` throwing `ConflictException` when transferring $K$ vehicles of model $M$ from `from_branch_id` would leave fewer than $K$ unreserved slots for upcoming bookings at `from_branch_id` (FR-22).
2. `createTransferOrder` and `approveTransferOrder` throwing `ConflictException` when `to_branch_id` current vehicles + incoming count exceeds `max_capacity` (`[TRANSFER-01]`, `[TRANSFER-02]`).
3. `dispatchTransfer` enforcing monotonic odometer (`odometer_at_dispatch >= vehicle.odometer`) and transitioning vehicles to `IN_TRANSIT`.
4. `receiveTransfer` enforcing `odometer_at_receipt >= odometer_at_dispatch`, transitioning healthy vehicles (`is_damaged = false`) to `AVAILABLE` at `to_branch_id`, and transitioning damaged vehicles (`is_damaged = true`) to `MAINTENANCE` with `item.status = 'DAMAGED'` (Mục 6.10 Bước 4).
5. `getBranchBalancingAlerts` returning `NEAR_FULL` warnings when branch occupancy $\ge$ `target_capacity_rate` (85%) and `MODEL_SHORTAGE` warnings when upcoming demand leaves $\le 1$ slot.

- [ ] **Step 2: Run the transfer order tests to verify they fail**

Run: `npx --prefix Backend ts-node -r tsconfig-paths/register --test Backend/src/modules/transfer-orders/transfer-orders.service.spec.ts`
Expected: FAIL (`NotImplementedException`).

- [ ] **Step 3: Update `create-transfer-order.dto.ts` and `receive-transfer.dto.ts`**

Add optional truck/driver/schedule fields (`truck_license_plate`, `driver_name`, `driver_phone`, `expected_departure_at`, `expected_arrival_at`) to `CreateTransferOrderDto`, and optional `is_damaged?: boolean` and `condition_note?: string` to `ReceiveItemDto`.

- [ ] **Step 4: Implement `TransferOrdersService` and add `GET /transfer-orders/alerts` to `TransferOrdersController`**

Implement `createTransferOrder`, `approveTransferOrder`, `dispatchTransfer`, `receiveTransfer`, `cancelTransferOrder`, `findAll`, `findOne`, and `getBranchBalancingAlerts` in `Backend/src/modules/transfer-orders/transfer-orders.service.ts`. Include fallback capacity checking when `this.branchesService.checkBranchCapacity` throws `NotImplementedException`.

- [ ] **Step 5: Run the transfer order tests and full monorepo verification**

Run: `npx --prefix Backend ts-node -r tsconfig-paths/register --test Backend/src/modules/transfer-orders/transfer-orders.service.spec.ts && npm --prefix Shared/types run build && npm --prefix Backend run build`
Expected: All tests PASS and `Backend` compiles with 0 errors.

- [ ] **Step 6: Commit**

```bash
git add Backend/src/modules/transfer-orders
git commit -m "feat(transfer-orders): implement truck transfer lifecycle, capacity guard, source slot guard, and alerts"
```
