-- ============================================================================
-- MIGRATION 009: EXTERNAL GARAGE MAINTENANCE RECORDS & 2.000 KM ODO ALIGNMENT
-- Issue: BE3-05
-- Domain: Quản lý lịch sử bảo dưỡng / sửa chữa gara ngoài (maintenance_records)
--         và chuẩn hóa chu kỳ bảo dưỡng mặc định 2.000 km trên bảng vehicles.
-- ============================================================================

-- Đảm bảo ngưỡng bảo dưỡng định kỳ mặc định thống nhất 2.000 km (idempotent với migration 006)
ALTER TABLE "vehicles"
  ALTER COLUMN "maintenance_interval_km" SET DEFAULT 2000;

UPDATE "vehicles"
SET "maintenance_interval_km" = 2000
WHERE "maintenance_interval_km" = 5000;

CREATE TABLE IF NOT EXISTS "maintenance_records" (
  "record_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "vehicle_id" uuid NOT NULL REFERENCES "vehicles"("vehicle_id") ON DELETE RESTRICT,
  "branch_id" uuid NOT NULL REFERENCES "branches"("branch_id") ON DELETE RESTRICT,
  "garage_name" varchar(150) NOT NULL,
  "work_summary" text NOT NULL,
  "cost" numeric(12,2) NOT NULL DEFAULT 0 CHECK ("cost" >= 0),
  "odo_at_maintenance" integer NOT NULL DEFAULT 0 CHECK ("odo_at_maintenance" >= 0),
  "next_maintenance_odo" integer CHECK ("next_maintenance_odo" IS NULL OR "next_maintenance_odo" >= 0),
  "status" varchar(20) NOT NULL DEFAULT 'IN_PROGRESS'
      CHECK ("status" IN ('IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  "created_by" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL,
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_maintenance_records_vehicle ON "maintenance_records"("vehicle_id");
CREATE INDEX IF NOT EXISTS idx_maintenance_records_branch ON "maintenance_records"("branch_id");
CREATE INDEX IF NOT EXISTS idx_maintenance_records_status ON "maintenance_records"("status");
CREATE INDEX IF NOT EXISTS idx_maintenance_records_started_at ON "maintenance_records"("started_at");

DROP TRIGGER IF EXISTS trg_maintenance_records_updated_at ON "maintenance_records";
CREATE TRIGGER trg_maintenance_records_updated_at
  BEFORE UPDATE ON "maintenance_records"
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE "maintenance_records" ENABLE ROW LEVEL SECURITY;
