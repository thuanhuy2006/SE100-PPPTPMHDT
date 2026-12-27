-- ============================================================================
-- MIGRATION 018: HỦY PHIẾU BẢO DƯỠNG TRẢ XE VỀ TRẠNG THÁI TRƯỚC ĐÓ
-- Assigned to: SANG (BE3-24)
-- Trước đây trigger của migration 010 luôn đưa xe về AVAILABLE khi hủy phiếu,
-- nên xe đang CLEANING gửi gara rồi hủy phiếu sẽ thành AVAILABLE dù chưa vệ sinh.
-- Chạy sau 010_maintenance_vehicle_sync_trigger.sql và 017. Idempotent.
-- ============================================================================

ALTER TABLE "maintenance_records"
  ADD COLUMN IF NOT EXISTS "previous_vehicle_status" varchar(20);

-- Ghi trạng thái xe ngay trước khi trigger AFTER INSERT chuyển xe sang MAINTENANCE
CREATE OR REPLACE FUNCTION fn_capture_previous_vehicle_status()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.previous_vehicle_status IS NULL THEN
    SELECT "status" INTO NEW.previous_vehicle_status
    FROM "vehicles"
    WHERE "vehicle_id" = NEW.vehicle_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_capture_previous_vehicle_status ON "maintenance_records";
CREATE TRIGGER trg_capture_previous_vehicle_status
  BEFORE INSERT ON "maintenance_records"
  FOR EACH ROW
  EXECUTE FUNCTION fn_capture_previous_vehicle_status();

CREATE OR REPLACE FUNCTION fn_sync_vehicle_on_maintenance_change()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'IN_PROGRESS' THEN
    UPDATE "vehicles"
    SET
      "status" = 'MAINTENANCE',
      "odometer" = GREATEST("odometer", COALESCE(NEW.odo_at_maintenance, "odometer"))
    WHERE "vehicle_id" = NEW.vehicle_id;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'IN_PROGRESS' AND NEW.status = 'COMPLETED' THEN
    UPDATE "vehicles"
    SET
      "status" = 'AVAILABLE',
      "last_maintenance_odo" = COALESCE(NEW.odo_at_maintenance, "odometer"),
      "odometer" = GREATEST("odometer", COALESCE(NEW.odo_at_maintenance, "odometer"))
    WHERE "vehicle_id" = NEW.vehicle_id;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'IN_PROGRESS' AND NEW.status = 'CANCELLED' THEN
    -- Phiếu tạo trước migration này không có previous_vehicle_status -> giữ cách cũ (AVAILABLE)
    UPDATE "vehicles"
    SET "status" = COALESCE(NEW.previous_vehicle_status, 'AVAILABLE')
    WHERE "vehicle_id" = NEW.vehicle_id
      AND "status" = 'MAINTENANCE';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

NOTIFY pgrst, 'reload schema';
