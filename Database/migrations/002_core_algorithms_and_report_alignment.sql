-- ============================================================================
-- MIGRATION 002: CORE ALGORITHMS & BÁO CÁO TIẾN ĐỘ ĐỢT 1 ALIGNMENT
-- Assigned to: THUẬN
-- Immutable Migration: Extends the 12 core tables without breaking compatibility
-- with existing modules (Trạng & Sang).
-- ============================================================================

-- 1. CUSTOMERS: Legal Profile (KYC), 2025 Driver License Class & Issue Date, Refund Bank Account
ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "date_of_birth" date,
  ADD COLUMN IF NOT EXISTS "nationality" varchar(80) NOT NULL DEFAULT 'VN',
  ADD COLUMN IF NOT EXISTS "license_class" varchar(20) NOT NULL DEFAULT 'A1',
  ADD COLUMN IF NOT EXISTS "license_issue_date" date,
  ADD COLUMN IF NOT EXISTS "license_expiry_date" date,
  ADD COLUMN IF NOT EXISTS "kyc_status" varchar(30) NOT NULL DEFAULT 'PRE_VERIFIED',
  ADD COLUMN IF NOT EXISTS "refund_bank_account" text;

ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_license_class_check";
ALTER TABLE "customers" ADD CONSTRAINT "customers_license_class_check"
  CHECK ("license_class" IN ('A1', 'A', 'A2', 'INTERNATIONAL'));

ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_kyc_status_check";
ALTER TABLE "customers" ADD CONSTRAINT "customers_kyc_status_check"
  CHECK ("kyc_status" IN ('PENDING', 'PRE_VERIFIED', 'ORIGINAL_VERIFIED'));

-- 2. VEHICLES: Periodic Maintenance ODO Thresholds & 'LOST' Status (Xe thất lạc)
ALTER TABLE "vehicles"
  ADD COLUMN IF NOT EXISTS "maintenance_interval_km" int NOT NULL DEFAULT 5000,
  ADD COLUMN IF NOT EXISTS "last_maintenance_odo" int NOT NULL DEFAULT 0;

ALTER TABLE "vehicles" DROP CONSTRAINT IF EXISTS "vehicles_status_check";
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_status_check"
  CHECK ("status" IN ('AVAILABLE', 'RESERVED', 'RENTED', 'MAINTENANCE', 'IN_TRANSIT', 'CLEANING', 'DECOMMISSIONED', 'LOST'));

-- 3. PROMOTIONS: Holiday Campaign Conditions (Min Rental Days, Applicable Models & Branches)
ALTER TABLE "promotions"
  ADD COLUMN IF NOT EXISTS "min_rental_days" int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "applicable_model_ids" uuid[],
  ADD COLUMN IF NOT EXISTS "applicable_branch_ids" uuid[];

-- 4. RENTAL AGREEMENTS: Walk-in vs Online Channel, Overdue Flag, Incident Processing, Cancellation & Buffer Days
ALTER TABLE "rental_agreements"
  ADD COLUMN IF NOT EXISTS "rental_channel" varchar(20) NOT NULL DEFAULT 'ONLINE',
  ADD COLUMN IF NOT EXISTS "is_overdue" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "overdue_flagged_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "cancel_reason" varchar(40),
  ADD COLUMN IF NOT EXISTS "refund_amount" numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "buffer_days" int NOT NULL DEFAULT 1;

ALTER TABLE "rental_agreements" DROP CONSTRAINT IF EXISTS "rental_agreements_status_check";
ALTER TABLE "rental_agreements" ADD CONSTRAINT "rental_agreements_status_check"
  CHECK ("status" IN ('PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING', 'COMPLETED', 'CANCELLED'));

ALTER TABLE "rental_agreements" DROP CONSTRAINT IF EXISTS "rental_agreements_channel_check";
ALTER TABLE "rental_agreements" ADD CONSTRAINT "rental_agreements_channel_check"
  CHECK ("rental_channel" IN ('ONLINE', 'WALK_IN'));

-- 5. TRANSFER ORDERS & ITEMS: Truck/Driver Metadata & Damaged/Missing Inspection at Destination
ALTER TABLE "transfer_orders"
  ADD COLUMN IF NOT EXISTS "truck_license_plate" varchar(30),
  ADD COLUMN IF NOT EXISTS "driver_name" varchar(150),
  ADD COLUMN IF NOT EXISTS "driver_phone" varchar(20),
  ADD COLUMN IF NOT EXISTS "expected_departure_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "expected_arrival_at" timestamptz;

ALTER TABLE "transfer_order_items"
  ADD COLUMN IF NOT EXISTS "condition_note" text;

ALTER TABLE "transfer_order_items" DROP CONSTRAINT IF EXISTS "transfer_order_items_status_check";
ALTER TABLE "transfer_order_items" ADD CONSTRAINT "transfer_order_items_status_check"
  CHECK ("status" IN ('PLANNED', 'DISPATCHED', 'RECEIVED', 'DAMAGED', 'MISSING', 'CANCELLED'));

-- 6. UPDATE TRANSFER COMPLETION TRIGGER:
-- Healthy received vehicles ('RECEIVED') become 'AVAILABLE' at destination branch;
-- Vehicles damaged in transit ('DAMAGED') relocate to destination branch with status 'MAINTENANCE'.
CREATE OR REPLACE FUNCTION fn_auto_update_vehicle_on_transfer_completed()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'COMPLETED' AND OLD.status != 'COMPLETED' THEN
        UPDATE "vehicles"
        SET
            "current_branch_id" = NEW.to_branch_id,
            "status" = 'AVAILABLE'
        WHERE "vehicle_id" IN (
            SELECT "vehicle_id"
            FROM "transfer_order_items"
            WHERE "transfer_order_id" = NEW.transfer_order_id
              AND "status" = 'RECEIVED'
        );

        UPDATE "vehicles"
        SET
            "current_branch_id" = NEW.to_branch_id,
            "status" = 'MAINTENANCE'
        WHERE "vehicle_id" IN (
            SELECT "vehicle_id"
            FROM "transfer_order_items"
            WHERE "transfer_order_id" = NEW.transfer_order_id
              AND "status" = 'DAMAGED'
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
