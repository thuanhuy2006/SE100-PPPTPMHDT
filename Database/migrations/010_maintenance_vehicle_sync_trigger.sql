-- ============================================================================
-- MIGRATION 010: ATOMIC MAINTENANCE RECORD <-> VEHICLE STATUS SYNC TRIGGER
-- Domain: Đảm bảo cập nhật phiếu bảo dưỡng (IN_PROGRESS / COMPLETED / CANCELLED)
--         và trạng thái/ODO bảng vehicles luôn đồng bộ trong cùng 1 transaction DB.
-- ============================================================================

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
    UPDATE "vehicles"
    SET "status" = 'AVAILABLE'
    WHERE "vehicle_id" = NEW.vehicle_id
      AND "status" = 'MAINTENANCE';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_vehicle_on_maintenance_change ON "maintenance_records";
CREATE TRIGGER trg_sync_vehicle_on_maintenance_change
  AFTER INSERT OR UPDATE OF status ON "maintenance_records"
  FOR EACH ROW
  EXECUTE FUNCTION fn_sync_vehicle_on_maintenance_change();
