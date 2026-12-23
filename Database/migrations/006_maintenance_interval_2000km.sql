-- ============================================================================
-- MIGRATION 006: MAINTENANCE INTERVAL 2.000 KM
-- Issue: BE2-08
-- Domain: Chu kỳ bảo dưỡng mặc định 2.000 km (migration 002 đặt mặc định 5.000 km).
-- ============================================================================

ALTER TABLE "vehicles"
  ALTER COLUMN "maintenance_interval_km" SET DEFAULT 2000;

-- Đưa các xe còn giữ giá trị mặc định cũ về chu kỳ mới
UPDATE "vehicles"
SET "maintenance_interval_km" = 2000
WHERE "maintenance_interval_km" = 5000;
