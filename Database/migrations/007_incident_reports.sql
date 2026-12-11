-- ============================================================================
-- MIGRATION 007: INCIDENT REPORTS & RESOLUTION WORKFLOW
-- Issue: BE1-06
-- Domain: Quản lý biên bản sự cố trong thời gian thuê & quyết toán sự cố
-- ============================================================================

CREATE TABLE IF NOT EXISTS "incident_reports" (
  "incident_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "agreement_id" uuid NOT NULL REFERENCES "rental_agreements"("agreement_id") ON DELETE RESTRICT,
  "item_id" uuid REFERENCES "rental_agreement_items"("item_id") ON DELETE SET NULL,
  "vehicle_id" uuid REFERENCES "vehicles"("vehicle_id") ON DELETE SET NULL,
  "reported_by" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL,
  "occurred_at" timestamptz NOT NULL DEFAULT now(),
  "location" text,
  "description" text NOT NULL,
  "photos" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "severity" varchar(20) NOT NULL DEFAULT 'MEDIUM'
      CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  "fault_party" varchar(30) NOT NULL
      CHECK ("fault_party" IN ('CUSTOMER', 'VEHICLE_TECHNICAL', 'FORCE_MAJEURE')),
  "resolution_type" varchar(30)
      CHECK ("resolution_type" IN ('CONTINUE', 'SWAP_VEHICLE', 'TERMINATE_TRIP', 'VEHICLE_LOST')),
  "garage_quote_amount" numeric(12,2) NOT NULL DEFAULT 0,
  "compensation_amount" numeric(12,2) NOT NULL DEFAULT 0,
  "refund_amount" numeric(12,2) NOT NULL DEFAULT 0,
  "resolution_note" text,
  "status" varchar(20) NOT NULL DEFAULT 'OPEN'
      CHECK ("status" IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED')),
  "resolved_at" timestamptz,
  "resolved_by" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_incident_reports_agreement ON "incident_reports"("agreement_id");
CREATE INDEX IF NOT EXISTS idx_incident_reports_vehicle ON "incident_reports"("vehicle_id");
CREATE INDEX IF NOT EXISTS idx_incident_reports_status ON "incident_reports"("status");

DROP TRIGGER IF EXISTS trg_incident_reports_updated_at ON "incident_reports";
CREATE TRIGGER trg_incident_reports_updated_at
  BEFORE UPDATE ON "incident_reports"
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE "incident_reports" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers can view their own incident reports" ON "incident_reports";
CREATE POLICY "Customers can view their own incident reports"
  ON "incident_reports" FOR SELECT
  USING (
    agreement_id IN (
      SELECT ra.agreement_id
      FROM "rental_agreements" ra
      JOIN "customers" c ON ra.customer_id = c.customer_id
      WHERE c.user_id = auth.uid()
    )
  );
