-- ============================================================================
-- MIGRATION 008: VEHICLE GPS TELEMETRY & GEOFENCE TRACKING
-- Issue: BE1-07
-- Domain: Lưu tọa độ GPS thời gian thực, trạng thái geofence & mất tín hiệu
-- ============================================================================

CREATE TABLE IF NOT EXISTS "vehicle_gps" (
  "vehicle_id" uuid PRIMARY KEY REFERENCES "vehicles"("vehicle_id") ON DELETE CASCADE,
  "lat" double precision NOT NULL,
  "lng" double precision NOT NULL,
  "speed_kmh" numeric(6,2) NOT NULL DEFAULT 0,
  "battery_pct" smallint NOT NULL DEFAULT 100 CHECK ("battery_pct" BETWEEN 0 AND 100),
  "location_label" text,
  "gps_status" varchar(20) NOT NULL DEFAULT 'ONLINE'
      CHECK ("gps_status" IN ('ONLINE', 'SIGNAL_LOST', 'OUT_OF_ZONE')),
  "last_ping_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_gps_status ON "vehicle_gps"("gps_status");
CREATE INDEX IF NOT EXISTS idx_vehicle_gps_last_ping ON "vehicle_gps"("last_ping_at");

DROP TRIGGER IF EXISTS trg_vehicle_gps_updated_at ON "vehicle_gps";
CREATE TRIGGER trg_vehicle_gps_updated_at
  BEFORE UPDATE ON "vehicle_gps"
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE "vehicle_gps" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read vehicle gps" ON "vehicle_gps";
CREATE POLICY "Public read vehicle gps"
  ON "vehicle_gps" FOR SELECT
  USING (true);
