-- ============================================================================
-- SE100 - SUPABASE SYNC & SEED (ONE-SHOT IDEMPOTENT SCRIPT)
-- ============================================================================
-- Dùng cho Supabase đã chạy migrations 001 -> 003 (hoặc cần đồng bộ lên mới nhất).
-- Chạy toàn bộ file này 1 lần trong Supabase Dashboard -> SQL Editor -> RUN.
-- Bao gồm: Migrations 004 -> 024 (đầy đủ 010a/010b, 011a/011b, 012 đến 024)
--          + Seed dữ liệu mẫu (Đà Lạt).
-- Chạy lại cũng an toàn (idempotent): phần seed chỉ thêm dòng còn thiếu (ON CONFLICT DO NOTHING),
-- không ghi đè trạng thái xe, số km, chi nhánh hay hồ sơ khách đang có trong DB.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- [004] PAYMENT REVERSAL (GIAO DỊCH ĐẢO)
-- ----------------------------------------------------------------------------
ALTER TABLE "payment_transactions"
  DROP CONSTRAINT IF EXISTS "payment_transactions_transaction_type_check";

ALTER TABLE "payment_transactions"
  ADD CONSTRAINT "payment_transactions_transaction_type_check"
  CHECK ("transaction_type" IN ('DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT', 'REFUND', 'REVERSAL'));

ALTER TABLE "payment_transactions"
  ADD COLUMN IF NOT EXISTS "reason" text,
  ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_payment_reversal_once"
  ON "payment_transactions"("related_transaction_id")
  WHERE "transaction_type" = 'REVERSAL';

CREATE INDEX IF NOT EXISTS "idx_payments_created_at"
  ON "payment_transactions"("created_at");

-- ----------------------------------------------------------------------------
-- [005] TRAFFIC FINE AUTO-SYNC (PHẠT NGUỘI TỰ ĐỘNG)
-- ----------------------------------------------------------------------------
ALTER TABLE "receivable_debts"
  ADD COLUMN IF NOT EXISTS "provider_violation_id" varchar(150),
  ADD COLUMN IF NOT EXISTS "violated_at" timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_debts_provider_violation"
  ON "receivable_debts"("provider_violation_id")
  WHERE "provider_violation_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_debts_status_due_date"
  ON "receivable_debts"("status", "due_date");

-- ----------------------------------------------------------------------------
-- [006] MAINTENANCE INTERVAL 2.000 KM
-- ----------------------------------------------------------------------------
ALTER TABLE "vehicles"
  ALTER COLUMN "maintenance_interval_km" SET DEFAULT 2000;

UPDATE "vehicles"
SET "maintenance_interval_km" = 2000
WHERE "maintenance_interval_km" = 5000;

-- ----------------------------------------------------------------------------
-- [007] INCIDENT REPORTS & RESOLUTION WORKFLOW
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- [008] VEHICLE GPS TELEMETRY & GEOFENCE TRACKING
-- ----------------------------------------------------------------------------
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

-- [010] Không mở quyền đọc công khai: chỉ Backend (service role) truy cập vehicle_gps
DROP POLICY IF EXISTS "Public read vehicle gps" ON "vehicle_gps";

-- ----------------------------------------------------------------------------
-- [009] MAINTENANCE RECORDS (BẢO DƯỠNG GARA NGOÀI)
-- (sao chép nguyên văn từ Database/migrations/009_maintenance_records.sql)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- [010] ĐỒNG BỘ PHIẾU BẢO DƯỠNG <-> TRẠNG THÁI XE (TRIGGER)
-- (sao chép nguyên văn từ Database/migrations/010_maintenance_vehicle_sync_trigger.sql)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- [011] ATOMIC WRITE PLAN (fn_apply_write_plan)
-- (sao chép nguyên văn từ Database/migrations/011_atomic_write_plan.sql)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_apply_write_plan(p_ops jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_allowed CONSTANT text[] := ARRAY[
    'rental_agreements',
    'rental_agreement_items',
    'vehicles',
    'receivable_debts',
    'payment_transactions',
    'customers',
    'incident_reports',
    'maintenance_records'
  ];
  v_op      jsonb;
  v_kind    text;
  v_table   text;
  v_values  jsonb;
  v_match   jsonb;
  v_cols    text;
  v_where   text;
  v_key     text;
  v_val     jsonb;
  v_conds   text[];
  v_sql     text;
  v_rows    integer;
  v_min     integer;
  v_row     jsonb;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF p_ops IS NULL OR jsonb_typeof(p_ops) <> 'array' THEN
    RAISE EXCEPTION 'WRITE_PLAN_INVALID: p_ops must be a JSON array';
  END IF;

  FOR v_op IN SELECT value FROM jsonb_array_elements(p_ops) LOOP
    v_kind := v_op->>'op';
    v_table := v_op->>'table';
    v_values := v_op->'values';

    IF v_table IS NULL OR NOT (v_table = ANY (c_allowed)) THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: table % is not allowed', v_table;
    END IF;
    IF v_values IS NULL OR jsonb_typeof(v_values) <> 'object' OR v_values = '{}'::jsonb THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: values must be a non-empty object';
    END IF;

    -- Mọi cột trong values phải là cột thật của bảng
    SELECT k INTO v_key
    FROM jsonb_object_keys(v_values) AS k
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = v_table AND c.column_name = k
    )
    LIMIT 1;
    IF v_key IS NOT NULL THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: unknown column %.%', v_table, v_key;
    END IF;

    SELECT string_agg(quote_ident(k), ', ') INTO v_cols FROM jsonb_object_keys(v_values) AS k;

    IF v_kind = 'insert' THEN
      v_sql := format(
        'INSERT INTO public.%I AS t (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) RETURNING to_jsonb(t.*)',
        v_table, v_cols, v_cols, v_table
      );
      EXECUTE v_sql INTO v_row USING v_values;
      v_results := v_results || jsonb_build_array(v_row);

    ELSIF v_kind = 'update' THEN
      v_match := v_op->'match';
      IF v_match IS NULL OR jsonb_typeof(v_match) <> 'object' OR v_match = '{}'::jsonb THEN
        RAISE EXCEPTION 'WRITE_PLAN_INVALID: update on % needs a non-empty match', v_table;
      END IF;

      v_conds := ARRAY[]::text[];
      FOR v_key, v_val IN SELECT key, value FROM jsonb_each(v_match) LOOP
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_schema = 'public' AND c.table_name = v_table AND c.column_name = v_key
        ) THEN
          RAISE EXCEPTION 'WRITE_PLAN_INVALID: unknown match column %.%', v_table, v_key;
        END IF;

        IF jsonb_typeof(v_val) = 'null' THEN
          v_conds := v_conds || format('%I IS NULL', v_key);
        ELSIF jsonb_typeof(v_val) = 'object' AND v_val ? 'in' THEN
          v_conds := v_conds || format(
            '%I::text = ANY (ARRAY(SELECT jsonb_array_elements_text(%L::jsonb)))',
            v_key, v_val->'in'
          );
        ELSIF jsonb_typeof(v_val) = 'object' AND v_val ? 'neq' THEN
          v_conds := v_conds || format('%I::text IS DISTINCT FROM %L', v_key, v_val->>'neq');
        ELSE
          v_conds := v_conds || format('%I::text = %L', v_key, v_val #>> '{}');
        END IF;
      END LOOP;
      v_where := array_to_string(v_conds, ' AND ');

      v_sql := format(
        'UPDATE public.%I SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)) WHERE %s',
        v_table, v_cols, v_cols, v_table, v_where
      );
      EXECUTE v_sql USING v_values;
      GET DIAGNOSTICS v_rows = ROW_COUNT;

      v_min := COALESCE((v_op->>'min_rows')::integer, 0);
      IF v_rows < v_min THEN
        RAISE EXCEPTION 'WRITE_PLAN_GUARD: % on % matched % row(s), expected at least %',
          COALESCE(v_op->>'label', 'update'), v_table, v_rows, v_min;
      END IF;
      v_results := v_results || jsonb_build_array(jsonb_build_object('rows', v_rows));

    ELSE
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: unsupported op %', v_kind;
    END IF;
  END LOOP;

  RETURN v_results;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_apply_write_plan(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_apply_write_plan(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_apply_write_plan(jsonb) TO service_role;

-- PostgREST nạp lại schema để thấy hàm mới
NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- [SEED] DỮ LIỆU MẪU BAN ĐẦU (VALID RFC 4122 UUIDs - ĐÀ LẠT)
-- ----------------------------------------------------------------------------
INSERT INTO "branches" ("branch_id", "branch_name", "address", "phone", "max_capacity", "target_capacity_rate", "status")
VALUES
  ('10000000-0000-4000-8000-000000000001', 'Trạm Bến xe Liên tỉnh Đà Lạt', '01 Tô Hiến Thành, Phường 3, TP. Đà Lạt, Lâm Đồng', '02633821122', 30, 85.00, 'ACTIVE'),
  ('10000000-0000-4000-8000-000000000002', 'Trạm Chợ Đêm - Trung tâm Đà Lạt', '18 Nguyễn Thị Minh Khai, Phường 1, TP. Đà Lạt, Lâm Đồng', '02633768899', 25, 85.00, 'ACTIVE'),
  ('10000000-0000-4000-8000-000000000003', 'Trạm Khu du lịch Hồ Tuyền Lâm', 'Đường Hoa Phượng Tím, Phường 4, TP. Đà Lạt, Lâm Đồng', '02633554433', 20, 80.00, 'ACTIVE')
ON CONFLICT ("branch_id") DO NOTHING;

INSERT INTO "customers" (
  "customer_id", "full_name", "phone", "email", "address",
  "date_of_birth", "nationality", "id_type", "id_number",
  "license_number", "license_class", "license_issue_date", "license_expiry_date",
  "kyc_status", "is_restricted"
)
VALUES
  (
    '20000000-0000-4000-8000-000000000001',
    'Nguyễn Văn Thuận', '0987654321', 'thuan.nguyen@example.com',
    'Khu phố 6, Linh Trung, Thủ Đức, TP.HCM',
    '2000-05-10', 'VN', 'CCCD', '079200000123',
    '790120008899', 'A', '2025-02-15', '2035-02-15',
    'ORIGINAL_VERIFIED', false
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    'Lê Văn Trạng', '0912345678', 'trang.le@example.com',
    'Phường 1, TP. Đà Lạt, Lâm Đồng',
    '1999-08-20', 'VN', 'CCCD', '068199000456',
    '680119007788', 'A1', '2023-06-01', '2033-06-01',
    'ORIGINAL_VERIFIED', false
  )
ON CONFLICT ("customer_id") DO NOTHING;

INSERT INTO "vehicle_models" ("model_id", "model_name", "brand", "vehicle_type", "displacement", "daily_rent_price", "thumbnail_url", "description", "status")
VALUES
  ('30000000-0000-4000-8000-000000000001', 'Honda Vision 2024 Smartkey', 'Honda', 'SCOOTER', 110, 150000, 'https://motogo.vn/wp-content/uploads/2026/08/honda-vision.png', 'Xe tay ga quốc dân tiết kiệm xăng, cốp rộng, khóa thông minh smartkey.', 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000002', 'Honda Air Blade 125cc', 'Honda', 'SCOOTER', 125, 180000, 'https://motogo.vn/wp-content/uploads/2026/08/honda-airblade-1.png', 'Động cơ eSP+ mạnh mẽ, phanh ABS an toàn, leo dốc Đà Lạt khỏe.', 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000003', 'Yamaha Exciter 155 VVA', 'Yamaha', 'MANUAL_CLUTCH', 155, 200000, 'https://yamaha-motor.com.vn/wp/wp-content/uploads/2025/04/Exciter-155VVA-STD-Mat-Blue-004-768x576.png', 'Xe côn tay thể thao, thích hợp săn mây Cầu Đất, leo đèo Tà Nung.', 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000004', 'Honda Wave Alpha 110', 'Honda', 'SEMI_AUTOMATIC', 110, 100000, 'https://cdn.honda.com.vn/motorbike-versions/Image360/August2024/1725011319/7.png', 'Xe số bền bỉ, dễ đi dốc đèo, tiết kiệm nhiên liệu tối đa.', 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000005', 'VinFast Feliz S Smart Electric', 'VinFast', 'ELECTRIC', 0, 160000, 'https://motogo.vn/wp-content/uploads/2026/08/vf-feliz-1.png', 'Xe máy điện cao cấp, vận hành êm ái quanh Hồ Xuân Hương.', 'ACTIVE')
ON CONFLICT ("model_id") DO NOTHING;

INSERT INTO "vehicles" (
  "vehicle_id", "model_id", "current_branch_id", "license_plate",
  "odometer", "insurance_expiry_date", "maintenance_interval_km", "last_maintenance_odo", "status"
)
VALUES
  ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '49-B1 111.11', 1200, '2027-12-31', 2000, 1000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '49-B1 222.22', 3400, '2027-12-31', 2000, 2500, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '49-B1 333.33', 4200, '2027-12-31', 2000, 3000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', '49-B1 444.44', 8900, '2027-12-31', 2000, 8000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', '49-B1 555.55', 11000, '2027-12-31', 2000, 10000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', '49-MD1 666.66', 950, '2027-12-31', 2000, 0, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000007', '30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '49-B1 777.77', 2300, '2027-12-31', 2000, 2000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000008', '30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '49-B1 888.88', 4500, '2027-12-31', 2000, 4000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000009', '30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', '49-B1 999.99', 6100, '2027-12-31', 2000, 5000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', '49-B1 123.45', 1500, '2027-12-31', 2000, 1000, 'AVAILABLE'),
  ('40000000-0000-4000-8000-000000000011', '30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000003', '49-B1 678.90', 3100, '2027-12-31', 2000, 2000, 'AVAILABLE')
ON CONFLICT ("vehicle_id") DO NOTHING;

INSERT INTO "promotions" (
  "promotion_id", "code", "discount_type", "discount_value", "max_discount_amount",
  "min_rental_amount", "min_rental_days", "usage_limit", "used_count", "start_date", "end_date", "status"
)
VALUES
  ('50000000-0000-4000-8000-000000000001', 'CHAOHANHTRINH', 'PERCENTAGE', 10.00, 50000.00, 100000.00, 1, 1000, 12, '2025-01-01', '2027-12-31', 'ACTIVE'),
  ('50000000-0000-4000-8000-000000000002', 'SE100DEMO', 'FIXED_AMOUNT', 30000.00, 30000.00, 150000.00, 1, 500, 5, '2025-01-01', '2027-12-31', 'ACTIVE')
ON CONFLICT ("promotion_id") DO NOTHING;

INSERT INTO "surcharge_policies" ("policy_id", "policy_code", "policy_name", "charge_type", "amount", "branch_id", "is_active", "description")
VALUES
  ('60000000-0000-4000-8000-000000000001', 'HELMET_LOST', 'Mất / Hư hỏng Mũ bảo hiểm đạt chuẩn CR', 'FIXED_AMOUNT', 150000.00, NULL, true, 'Áp dụng cho mỗi chiếc mũ bảo hiểm bị mất hoặc nứt vỡ khi trả xe.'),
  ('60000000-0000-4000-8000-000000000002', 'RAINCOAT_LOST', 'Mất Áo mưa thương hiệu MotoRental', 'FIXED_AMOUNT', 50000.00, NULL, true, 'Phí bồi thường áo mưa cánh dơi.'),
  ('60000000-0000-4000-8000-000000000003', 'PHONE_HOLDER_LOST', 'Mất / Gãy Giá đỡ điện thoại hợp kim', 'FIXED_AMOUNT', 100000.00, NULL, true, 'Phí bồi thường giá đỡ điện thoại gắn chân gương.'),
  ('60000000-0000-4000-8000-000000000004', 'HEAVY_DIRT_CLEANING', 'Phí vệ sinh chuyên sâu (bùn đất nặng / đi đèo)', 'FIXED_AMOUNT', 70000.00, NULL, true, 'Áp dụng khi xe bám bùn đất dày cần rửa gầm & xích chuyên sâu.')
ON CONFLICT ("policy_id") DO NOTHING;

INSERT INTO "vehicle_gps" ("vehicle_id", "lat", "lng", "speed_kmh", "battery_pct", "location_label", "gps_status", "last_ping_at")
VALUES
  ('40000000-0000-4000-8000-000000000001', 11.9404, 108.4583, 0, 95, 'Trạm Tô Hiến Thành, TP. Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000002', 11.9425, 108.4368, 28, 88, 'Khu vực Chợ Đêm Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000003', 11.8970, 108.4310, 35, 76, 'Đường ven Hồ Tuyền Lâm, Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000004', 11.9482, 108.4451, 0, 91, 'Đường Bùi Thị Xuân, Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000005', 11.8710, 108.5320, 42, 64, 'Khu vực Đồi chè Cầu Đất, Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000006', 11.7340, 108.3740, 56, 52, 'Quốc lộ 20 - Đức Trọng (Ngoài vùng 18km)', 'OUT_OF_ZONE', now()),
  ('40000000-0000-4000-8000-000000000007', 11.9331, 108.4412, 0, 18, 'Đường Trần Phú, TP. Đà Lạt (Pin yếu)', 'SIGNAL_LOST', now() - interval '45 minutes'),
  ('40000000-0000-4000-8000-000000000008', 11.9395, 108.4601, 0, 99, 'Trạm Tô Hiến Thành, TP. Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000009', 11.9440, 108.4380, 18, 84, 'Đường Nguyễn Thị Minh Khai, Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000010', 11.9510, 108.4490, 0, 79, 'Khu vực Đại học Đà Lạt', 'ONLINE', now()),
  ('40000000-0000-4000-8000-000000000011', 11.9220, 108.4550, 0, 92, 'Trung tâm TP. Đà Lạt', 'ONLINE', now())
ON CONFLICT ("vehicle_id") DO NOTHING;

-- ============================================================================
-- MIGRATION 011b: BUCKET STORAGE RIÊNG TƯ CHO ẢNH GIẤY TỜ KYC
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kyc-documents', 'kyc-documents', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "KYC owner insert" ON storage.objects;
CREATE POLICY "KYC owner insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'kyc-documents' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "KYC owner select" ON storage.objects;
CREATE POLICY "KYC owner select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'kyc-documents' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "KYC owner update" ON storage.objects;
CREATE POLICY "KYC owner update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'kyc-documents' AND (storage.foldername(name))[1] = auth.uid()::text);

-- ============================================================================
-- MIGRATION 012: MÃ OTP XÁC THỰC QUA EMAIL
-- ============================================================================
CREATE TABLE IF NOT EXISTS "email_otps" (
  "otp_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "email" varchar(255) NOT NULL,
  "purpose" varchar(20) NOT NULL CHECK ("purpose" IN ('REGISTER', 'RESET_PASSWORD')),
  "code_hash" char(64) NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "consumed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_email_otps_lookup"
  ON "email_otps" ("email", "purpose", "created_at" DESC);

ALTER TABLE "email_otps" ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- MIGRATION 013: TRANSFER ORDERS IN fn_apply_write_plan (BE1-12)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fn_apply_write_plan(p_ops jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_allowed CONSTANT text[] := ARRAY[
    'rental_agreements',
    'rental_agreement_items',
    'vehicles',
    'receivable_debts',
    'payment_transactions',
    'customers',
    'incident_reports',
    'maintenance_records',
    'transfer_orders',
    'transfer_order_items'
  ];
  v_op      jsonb;
  v_kind    text;
  v_table   text;
  v_values  jsonb;
  v_match   jsonb;
  v_cols    text;
  v_where   text;
  v_key     text;
  v_val     jsonb;
  v_conds   text[];
  v_sql     text;
  v_rows    integer;
  v_min     integer;
  v_row     jsonb;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF p_ops IS NULL OR jsonb_typeof(p_ops) <> 'array' THEN
    RAISE EXCEPTION 'WRITE_PLAN_INVALID: p_ops must be a JSON array';
  END IF;

  FOR v_op IN SELECT value FROM jsonb_array_elements(p_ops) LOOP
    v_kind := v_op->>'op';
    v_table := v_op->>'table';
    v_values := v_op->'values';

    IF v_table IS NULL OR NOT (v_table = ANY (c_allowed)) THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: table % is not allowed', v_table;
    END IF;
    IF v_values IS NULL OR jsonb_typeof(v_values) <> 'object' OR v_values = '{}'::jsonb THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: values must be a non-empty object';
    END IF;

    SELECT k INTO v_key
    FROM jsonb_object_keys(v_values) AS k
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = v_table AND c.column_name = k
    )
    LIMIT 1;
    IF v_key IS NOT NULL THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: unknown column %.%', v_table, v_key;
    END IF;

    SELECT string_agg(quote_ident(k), ', ') INTO v_cols FROM jsonb_object_keys(v_values) AS k;

    IF v_kind = 'insert' THEN
      v_sql := format(
        'INSERT INTO public.%I AS t (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) RETURNING to_jsonb(t.*)',
        v_table, v_cols, v_cols, v_table
      );
      EXECUTE v_sql INTO v_row USING v_values;
      v_results := v_results || jsonb_build_array(v_row);

    ELSIF v_kind = 'update' THEN
      v_match := v_op->'match';
      IF v_match IS NULL OR jsonb_typeof(v_match) <> 'object' OR v_match = '{}'::jsonb THEN
        RAISE EXCEPTION 'WRITE_PLAN_INVALID: update on % needs a non-empty match', v_table;
      END IF;

      v_conds := ARRAY[]::text[];
      FOR v_key, v_val IN SELECT key, value FROM jsonb_each(v_match) LOOP
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_schema = 'public' AND c.table_name = v_table AND c.column_name = v_key
        ) THEN
          RAISE EXCEPTION 'WRITE_PLAN_INVALID: unknown match column %.%', v_table, v_key;
        END IF;

        IF jsonb_typeof(v_val) = 'null' THEN
          v_conds := v_conds || format('%I IS NULL', v_key);
        ELSIF jsonb_typeof(v_val) = 'object' AND v_val ? 'in' THEN
          v_conds := v_conds || format(
            '%I::text = ANY (ARRAY(SELECT jsonb_array_elements_text(%L::jsonb)))',
            v_key, v_val->'in'
          );
        ELSIF jsonb_typeof(v_val) = 'object' AND v_val ? 'neq' THEN
          v_conds := v_conds || format('%I::text IS DISTINCT FROM %L', v_key, v_val->>'neq');
        ELSE
          v_conds := v_conds || format('%I::text = %L', v_key, v_val #>> '{}');
        END IF;
      END LOOP;
      v_where := array_to_string(v_conds, ' AND ');

      v_sql := format(
        'UPDATE public.%I SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)) WHERE %s',
        v_table, v_cols, v_cols, v_table, v_where
      );
      EXECUTE v_sql USING v_values;
      GET DIAGNOSTICS v_rows = ROW_COUNT;

      v_min := COALESCE((v_op->>'min_rows')::integer, 0);
      IF v_rows < v_min THEN
        RAISE EXCEPTION 'WRITE_PLAN_GUARD: % on % matched % row(s), expected at least %',
          COALESCE(v_op->>'label', 'update'), v_table, v_rows, v_min;
      END IF;
      v_results := v_results || jsonb_build_array(jsonb_build_object('rows', v_rows));

    ELSE
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: unsupported op %', v_kind;
    END IF;
  END LOOP;

  RETURN v_results;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_apply_write_plan(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_apply_write_plan(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_apply_write_plan(jsonb) TO service_role;

-- ============================================================================
-- MIGRATION 014: LOCKED BOOKING CREATION (fn_create_booking_locked) - BE1-09
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fn_create_booking_locked(p_slot_checks jsonb, p_ops jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_allowed CONSTANT text[] := ARRAY['rental_agreements', 'rental_agreement_items', 'vehicles'];
  v_check     jsonb;
  v_branch    uuid;
  v_model     uuid;
  v_pickup    timestamptz;
  v_return    timestamptz;
  v_buffer    interval;
  v_qty       integer;
  v_remaining integer;
  v_known     text[];
  v_new       integer;
  v_bad_table text;
BEGIN
  IF p_slot_checks IS NULL OR jsonb_typeof(p_slot_checks) <> 'array' OR jsonb_array_length(p_slot_checks) = 0 THEN
    RAISE EXCEPTION 'BOOKING_INVALID: p_slot_checks must be a non-empty JSON array';
  END IF;
  IF p_ops IS NULL OR jsonb_typeof(p_ops) <> 'array' THEN
    RAISE EXCEPTION 'BOOKING_INVALID: p_ops must be a JSON array';
  END IF;

  SELECT op->>'table' INTO v_bad_table
  FROM jsonb_array_elements(p_ops) AS op
  WHERE NOT ((op->>'table') = ANY (c_allowed))
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'BOOKING_INVALID: table % is not allowed in a booking', v_bad_table;
  END IF;

  FOR v_check IN
    SELECT value FROM jsonb_array_elements(p_slot_checks)
    ORDER BY value->>'branch_id', value->>'model_id'
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtextextended('booking:' || (v_check->>'branch_id') || ':' || (v_check->>'model_id'), 0)
    );
  END LOOP;

  FOR v_check IN SELECT value FROM jsonb_array_elements(p_slot_checks) LOOP
    v_branch    := (v_check->>'branch_id')::uuid;
    v_model     := (v_check->>'model_id')::uuid;
    v_pickup    := (v_check->>'pickup_at')::timestamptz;
    v_return    := (v_check->>'return_at')::timestamptz;
    v_buffer    := make_interval(days => GREATEST(COALESCE((v_check->>'buffer_days')::integer, 1), 0));
    v_qty       := COALESCE((v_check->>'quantity')::integer, 0);
    v_remaining := COALESCE((v_check->>'remaining_slots')::integer, 0);
    v_known     := ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_check->'known_agreement_ids', '[]'::jsonb)));

    IF v_branch IS NULL OR v_model IS NULL OR v_pickup IS NULL OR v_return IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'BOOKING_INVALID: slot check needs branch_id, model_id, pickup_at, return_at, quantity';
    END IF;

    SELECT count(*) INTO v_new
    FROM public.rental_agreement_items i
    JOIN public.rental_agreements a ON a.agreement_id = i.agreement_id
    WHERE i.model_id = v_model
      AND a.pickup_branch_id = v_branch
      AND i.status <> 'CANCELLED'
      AND a.status IN ('PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING')
      AND NOT (
        a.status = 'PENDING_DEPOSIT'
        AND a.booking_expires_at IS NOT NULL
        AND a.booking_expires_at <= now()
      )
      AND NOT (a.agreement_id::text = ANY (v_known))
      AND (
        (a.expected_pickup_at - v_buffer < v_return AND a.expected_return_at + v_buffer > v_pickup)
        OR (a.return_branch_id <> v_branch AND a.expected_pickup_at <= v_pickup)
      );

    IF v_new + v_qty > v_remaining THEN
      RAISE EXCEPTION 'BOOKING_SLOT_TAKEN: model % at branch % has % slot(s) left, % taken meanwhile, % requested',
        v_model, v_branch, v_remaining, v_new, v_qty;
    END IF;
  END LOOP;

  RETURN public.fn_apply_write_plan(p_ops);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_create_booking_locked(jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_create_booking_locked(jsonb, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_create_booking_locked(jsonb, jsonb) TO service_role;

-- ============================================================================
-- MIGRATION 015: CHO PHÉP TRỐNG CCCD/GPLX & BỔ SUNG 3 KHO ẢNH STORAGE PRIVATE
-- ============================================================================
ALTER TABLE "customers"
  ALTER COLUMN "id_number" DROP NOT NULL;

UPDATE "customers" SET "id_number" = NULL WHERE "id_number" = '079201000999';
UPDATE "customers" SET "license_number" = NULL WHERE "license_number" = 'A1-9999888';

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('inspection-photos', 'inspection-photos', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('incident-photos',   'incident-photos',   false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('evidence-photos',   'evidence-photos',   false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- MIGRATION 016: OPERATIONS, PAYMENTS & SCHEDULER HARDENING
-- ============================================================================
ALTER TABLE "rental_agreement_items"
  ADD COLUMN IF NOT EXISTS "late_fee" numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "damage_fee" numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "accessory_fee" numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "cleaning_fee" numeric(12,2) NOT NULL DEFAULT 0;

ALTER TABLE "rental_agreements"
  ADD COLUMN IF NOT EXISTS "checkout_customer_signature" text,
  ADD COLUMN IF NOT EXISTS "checkout_staff_signature" text,
  ADD COLUMN IF NOT EXISTS "checkin_customer_signature" text,
  ADD COLUMN IF NOT EXISTS "checkin_staff_signature" text;

ALTER TABLE "payment_transactions"
  ADD COLUMN IF NOT EXISTS "expires_at" timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_payment_refund_once"
  ON "payment_transactions"("related_transaction_id")
  WHERE "transaction_type" = 'REFUND' AND "related_transaction_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_payments_pending_vnpay"
  ON "payment_transactions"("payment_method", "status", "expires_at")
  WHERE "payment_method" = 'VNPAY' AND "status" = 'PENDING';

UPDATE "rental_agreements"
SET "cancel_reason" = 'DEPOSIT_EXPIRED'
WHERE "status" = 'CANCELLED'
  AND ("cancel_reason" IS NULL OR "cancel_reason" = 'CUSTOMER_CANCELLED')
  AND "note" ILIKE '%15-minute deposit window expired%';

-- ============================================================================
-- MIGRATION 017: XỬ LÝ CẢNH BÁO SUPABASE SECURITY ADVISOR
-- ============================================================================
DO $$
DECLARE
  fn_sig text;
  fn_list text[] := ARRAY[
    'public.update_updated_at_column()',
    'public.fn_auto_update_vehicle_location_on_return()',
    'public.fn_auto_update_vehicle_on_transfer_completed()',
    'public.fn_sync_vehicle_on_maintenance_change()'
  ];
BEGIN
  FOREACH fn_sig IN ARRAY fn_list LOOP
    IF to_regprocedure(fn_sig) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public', fn_sig);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

DO $$
DECLARE
  tbl text;
  tbl_list text[] := ARRAY[
    'branches',
    'customers',
    'staffs',
    'vehicle_models',
    'vehicles',
    'promotions',
    'rental_agreements',
    'rental_agreement_items',
    'receivable_debts',
    'payment_transactions',
    'transfer_orders',
    'transfer_order_items',
    'surcharge_policies',
    'incident_reports',
    'vehicle_gps',
    'maintenance_records',
    'email_otps'
  ];
BEGIN
  FOREACH tbl IN ARRAY tbl_list LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    END IF;
  END LOOP;
END $$;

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

-- ============================================================================
-- MIGRATION 019: LỊCH SỬ ĐỔI XE CỦA HẠNG MỤC THUÊ (BE1-24)
-- Assigned to: THUẬN
-- Domain: Đổi xe giữa chuyến ghi đè vehicle_id của rental_agreement_items, nên phạt nguội
--         của xe cũ trong khoảng khách đã đi không còn tìm ra khách. Bảng mới lưu từng
--         đoạn khách giữ một xe (xe, từ lúc, đến lúc, ODO) khi xe bị đổi.
--
-- 1. Tạo bảng rental_item_vehicle_history (+ chỉ mục, bật RLS như các bảng khác, chỉ
--    service_role truy cập qua backend).
-- 2. Cho phép fn_apply_write_plan ghi bảng mới (thêm vào danh sách bảng của migration 013),
--    để đổi xe ghi lịch sử trong cùng transaction.
--
-- Chạy sau 013_transfer_orders_write_plan.sql. Idempotent.
-- Backend vẫn chạy khi chưa có 019: đổi xe bỏ qua bước ghi lịch sử (log cảnh báo) và tra
-- phạt nguội như trước; chạy 019 rồi thì lịch sử bắt đầu được ghi từ lần đổi xe tiếp theo.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "rental_item_vehicle_history" (
  "history_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "agreement_id" uuid NOT NULL REFERENCES "rental_agreements"("agreement_id") ON DELETE RESTRICT,
  "item_id" uuid NOT NULL REFERENCES "rental_agreement_items"("item_id") ON DELETE RESTRICT,
  "vehicle_id" uuid NOT NULL REFERENCES "vehicles"("vehicle_id") ON DELETE RESTRICT,
  "started_at" timestamptz NOT NULL,
  "ended_at" timestamptz NOT NULL,
  "start_odometer" integer,
  "end_odometer" integer,
  "reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "chk_vehicle_history_period" CHECK ("ended_at" >= "started_at")
);

CREATE INDEX IF NOT EXISTS idx_vehicle_history_vehicle_period
  ON "rental_item_vehicle_history"("vehicle_id", "started_at", "ended_at");
CREATE INDEX IF NOT EXISTS idx_vehicle_history_item
  ON "rental_item_vehicle_history"("item_id");

ALTER TABLE public.rental_item_vehicle_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rental_item_vehicle_history FROM anon, authenticated;
GRANT ALL ON TABLE public.rental_item_vehicle_history TO service_role;

CREATE OR REPLACE FUNCTION public.fn_apply_write_plan(p_ops jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_allowed CONSTANT text[] := ARRAY[
    'rental_agreements',
    'rental_agreement_items',
    'vehicles',
    'receivable_debts',
    'payment_transactions',
    'customers',
    'incident_reports',
    'maintenance_records',
    'transfer_orders',
    'transfer_order_items',
    'rental_item_vehicle_history'
  ];
  v_op      jsonb;
  v_kind    text;
  v_table   text;
  v_values  jsonb;
  v_match   jsonb;
  v_cols    text;
  v_where   text;
  v_key     text;
  v_val     jsonb;
  v_conds   text[];
  v_sql     text;
  v_rows    integer;
  v_min     integer;
  v_row     jsonb;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF p_ops IS NULL OR jsonb_typeof(p_ops) <> 'array' THEN
    RAISE EXCEPTION 'WRITE_PLAN_INVALID: p_ops must be a JSON array';
  END IF;

  FOR v_op IN SELECT value FROM jsonb_array_elements(p_ops) LOOP
    v_kind := v_op->>'op';
    v_table := v_op->>'table';
    v_values := v_op->'values';

    IF v_table IS NULL OR NOT (v_table = ANY (c_allowed)) THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: table % is not allowed', v_table;
    END IF;
    IF v_values IS NULL OR jsonb_typeof(v_values) <> 'object' OR v_values = '{}'::jsonb THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: values must be a non-empty object';
    END IF;

    -- Mọi cột trong values phải là cột thật của bảng
    SELECT k INTO v_key
    FROM jsonb_object_keys(v_values) AS k
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = v_table AND c.column_name = k
    )
    LIMIT 1;
    IF v_key IS NOT NULL THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: unknown column %.%', v_table, v_key;
    END IF;

    SELECT string_agg(quote_ident(k), ', ') INTO v_cols FROM jsonb_object_keys(v_values) AS k;

    IF v_kind = 'insert' THEN
      v_sql := format(
        'INSERT INTO public.%I AS t (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) RETURNING to_jsonb(t.*)',
        v_table, v_cols, v_cols, v_table
      );
      EXECUTE v_sql INTO v_row USING v_values;
      v_results := v_results || jsonb_build_array(v_row);

    ELSIF v_kind = 'update' THEN
      v_match := v_op->'match';
      IF v_match IS NULL OR jsonb_typeof(v_match) <> 'object' OR v_match = '{}'::jsonb THEN
        RAISE EXCEPTION 'WRITE_PLAN_INVALID: update on % needs a non-empty match', v_table;
      END IF;

      v_conds := ARRAY[]::text[];
      FOR v_key, v_val IN SELECT key, value FROM jsonb_each(v_match) LOOP
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_schema = 'public' AND c.table_name = v_table AND c.column_name = v_key
        ) THEN
          RAISE EXCEPTION 'WRITE_PLAN_INVALID: unknown match column %.%', v_table, v_key;
        END IF;

        IF jsonb_typeof(v_val) = 'null' THEN
          v_conds := v_conds || format('%I IS NULL', v_key);
        ELSIF jsonb_typeof(v_val) = 'object' AND v_val ? 'in' THEN
          v_conds := v_conds || format(
            '%I::text = ANY (ARRAY(SELECT jsonb_array_elements_text(%L::jsonb)))',
            v_key, v_val->'in'
          );
        ELSIF jsonb_typeof(v_val) = 'object' AND v_val ? 'neq' THEN
          v_conds := v_conds || format('%I::text IS DISTINCT FROM %L', v_key, v_val->>'neq');
        ELSE
          v_conds := v_conds || format('%I::text = %L', v_key, v_val #>> '{}');
        END IF;
      END LOOP;
      v_where := array_to_string(v_conds, ' AND ');

      v_sql := format(
        'UPDATE public.%I SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)) WHERE %s',
        v_table, v_cols, v_cols, v_table, v_where
      );
      EXECUTE v_sql USING v_values;
      GET DIAGNOSTICS v_rows = ROW_COUNT;

      v_min := COALESCE((v_op->>'min_rows')::integer, 0);
      IF v_rows < v_min THEN
        RAISE EXCEPTION 'WRITE_PLAN_GUARD: % on % matched % row(s), expected at least %',
          COALESCE(v_op->>'label', 'update'), v_table, v_rows, v_min;
      END IF;
      v_results := v_results || jsonb_build_array(jsonb_build_object('rows', v_rows));

    ELSE
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: unsupported op %', v_kind;
    END IF;
  END LOOP;

  RETURN v_results;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_apply_write_plan(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_apply_write_plan(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_apply_write_plan(jsonb) TO service_role;

-- PostgREST nạp lại schema để thấy hàm mới
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- MIGRATION 020: TRẢ XE TỪNG CHIẾC, CÔNG NỢ VÀ BIỂU PHÍ THEO QUY ĐỊNH (NV-01)
-- Assigned to: SINH
-- Domain: Một hợp đồng có nhiều xe, mỗi xe được trả và xử lý sự cố riêng, ở trạm bất kỳ.
--
-- 1. fn_create_booking_locked: ghi được payment_transactions (đổi đơn làm giá giảm thì tạo
--    khoản chờ hoàn), và xe đã trả không còn chiếm chỗ.
-- 2. fn_auto_update_vehicle_location_on_return: hợp đồng hoàn tất chỉ đụng tới xe còn ở ngoài.
-- 3. Cột mới cho hợp đồng, hạng mục, công nợ, giao dịch, sự cố và biểu phí.
--
-- Chạy sau 019. Idempotent, không xóa dữ liệu. Dữ liệu cũ chỉ đổi ở công nợ trả trễ (source = RULE).
-- PHẢI chạy TRƯỚC khi cập nhật backend: backend cũ vẫn đúng với bản này, còn backend mới cần các cột ở đây.
-- ============================================================================

-- 1. ĐẶT XE CÓ KHÓA: chép bản 014, đổi danh sách bảng được ghi và điều kiện chiếm chỗ
CREATE OR REPLACE FUNCTION public.fn_create_booking_locked(p_slot_checks jsonb, p_ops jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_allowed CONSTANT text[] := ARRAY['rental_agreements', 'rental_agreement_items', 'vehicles', 'payment_transactions'];
  v_check     jsonb;
  v_branch    uuid;
  v_model     uuid;
  v_pickup    timestamptz;
  v_return    timestamptz;
  v_buffer    interval;
  v_qty       integer;
  v_remaining integer;
  v_known     text[];
  v_new       integer;
  v_bad_table text;
BEGIN
  IF p_slot_checks IS NULL OR jsonb_typeof(p_slot_checks) <> 'array' OR jsonb_array_length(p_slot_checks) = 0 THEN
    RAISE EXCEPTION 'BOOKING_INVALID: p_slot_checks must be a non-empty JSON array';
  END IF;
  IF p_ops IS NULL OR jsonb_typeof(p_ops) <> 'array' THEN
    RAISE EXCEPTION 'BOOKING_INVALID: p_ops must be a JSON array';
  END IF;

  -- Kế hoạch ghi chỉ được đụng các bảng của nghiệp vụ đặt xe
  SELECT op->>'table' INTO v_bad_table
  FROM jsonb_array_elements(p_ops) AS op
  WHERE NOT ((op->>'table') = ANY (c_allowed))
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'BOOKING_INVALID: table % is not allowed in a booking', v_bad_table;
  END IF;

  -- 1. Khóa theo (chi nhánh, dòng xe), luôn theo cùng một thứ tự để tránh deadlock
  FOR v_check IN
    SELECT value FROM jsonb_array_elements(p_slot_checks)
    ORDER BY value->>'branch_id', value->>'model_id'
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtextextended('booking:' || (v_check->>'branch_id') || ':' || (v_check->>'model_id'), 0)
    );
  END LOOP;

  -- 2. Trong khóa: kiểm tra lại chỗ trống, chỉ tính các hạng mục backend chưa thấy
  FOR v_check IN SELECT value FROM jsonb_array_elements(p_slot_checks) LOOP
    v_branch    := (v_check->>'branch_id')::uuid;
    v_model     := (v_check->>'model_id')::uuid;
    v_pickup    := (v_check->>'pickup_at')::timestamptz;
    v_return    := (v_check->>'return_at')::timestamptz;
    v_buffer    := make_interval(days => GREATEST(COALESCE((v_check->>'buffer_days')::integer, 1), 0));
    v_qty       := COALESCE((v_check->>'quantity')::integer, 0);
    v_remaining := COALESCE((v_check->>'remaining_slots')::integer, 0);
    v_known     := ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_check->'known_agreement_ids', '[]'::jsonb)));

    IF v_branch IS NULL OR v_model IS NULL OR v_pickup IS NULL OR v_return IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'BOOKING_INVALID: slot check needs branch_id, model_id, pickup_at, return_at, quantity';
    END IF;

    SELECT count(*) INTO v_new
    FROM public.rental_agreement_items i
    JOIN public.rental_agreements a ON a.agreement_id = i.agreement_id
    WHERE i.model_id = v_model
      AND a.pickup_branch_id = v_branch
      AND i.status NOT IN ('CANCELLED', 'CHECKED_IN')
      AND a.status IN ('PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING')
      AND NOT (
        a.status = 'PENDING_DEPOSIT'
        AND a.booking_expires_at IS NOT NULL
        AND a.booking_expires_at <= now()
      )
      AND NOT (a.agreement_id::text = ANY (v_known))
      AND (
        -- trùng khung giờ (kể cả ngày đệm)
        (a.expected_pickup_at - v_buffer < v_return AND a.expected_return_at + v_buffer > v_pickup)
        -- hoặc đơn một chiều nhận trước, xe không quay về trạm này
        OR (a.return_branch_id <> v_branch AND a.expected_pickup_at <= v_pickup)
      );

    IF v_new + v_qty > v_remaining THEN
      RAISE EXCEPTION 'BOOKING_SLOT_TAKEN: model % at branch % has % slot(s) left, % taken meanwhile, % requested',
        v_model, v_branch, v_remaining, v_new, v_qty;
    END IF;
  END LOOP;

  -- 3. Ghi hợp đồng, hạng mục và giữ xe trong cùng transaction
  RETURN public.fn_apply_write_plan(p_ops);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_create_booking_locked(jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_create_booking_locked(jsonb, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_create_booking_locked(jsonb, jsonb) TO service_role;

-- 2. HỢP ĐỒNG HOÀN TẤT: chỉ đưa về trạm trả những xe còn ở ngoài. Xe đã trả trước đó có thể
--    đang cho khách khác thuê, xe LOST phải giữ nguyên: backend tự ghi trạng thái các xe này.
--    Phải khai báo lại search_path vì CREATE OR REPLACE xóa thiết lập của migration 017.
CREATE OR REPLACE FUNCTION public.fn_auto_update_vehicle_location_on_return()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'COMPLETED' AND OLD.status <> 'COMPLETED' THEN
    UPDATE "vehicles"
    SET
      "current_branch_id" = NEW.return_branch_id,
      "status" = 'CLEANING'
    WHERE "vehicle_id" IN (
      SELECT "vehicle_id"
      FROM "rental_agreement_items"
      WHERE "agreement_id" = NEW.agreement_id
        AND "vehicle_id" IS NOT NULL
        AND "status" = 'CHECKED_OUT'
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- 3. HỢP ĐỒNG: lock_version tăng mỗi lần sửa. Backend ghi kèm phiên bản đã đọc, nên hai trạm
--    nhận hai xe cuối cùng lúc thì một bên bị chặn (409) và thử lại.
--    Dùng số nguyên vì fn_apply_write_plan so khớp dạng chữ (cột::text = giá trị).
ALTER TABLE "rental_agreements"
  ADD COLUMN IF NOT EXISTS "lock_version" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "originals_verified_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "originals_verified_by" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.fn_bump_agreement_lock_version()
RETURNS TRIGGER AS $$
BEGIN
  NEW.lock_version = OLD.lock_version + 1;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_agreements_lock_version ON "rental_agreements";
CREATE TRIGGER trg_agreements_lock_version
  BEFORE UPDATE ON "rental_agreements"
  FOR EACH ROW EXECUTE FUNCTION fn_bump_agreement_lock_version();

-- 4. HẠNG MỤC: trạm nhận xe thực tế và chữ ký của từng lần trả
ALTER TABLE "rental_agreement_items"
  ADD COLUMN IF NOT EXISTS "actual_return_branch_id" uuid REFERENCES "branches"("branch_id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "checkin_customer_signature" text,
  ADD COLUMN IF NOT EXISTS "checkin_staff_signature" text;

-- 5. CÔNG NỢ: tiền thuê còn thiếu; RULE = hệ thống tính (không hủy được), ENTERED = người nhập
ALTER TABLE "receivable_debts" DROP CONSTRAINT IF EXISTS "receivable_debts_debt_type_check";
ALTER TABLE "receivable_debts" ADD CONSTRAINT "receivable_debts_debt_type_check"
  CHECK ("debt_type" IN ('DAMAGE_COMPENSATION', 'LOST_ACCESSORY', 'LATE_RETURN', 'TRAFFIC_FINE', 'UNPAID_RENTAL', 'OTHER'));

ALTER TABLE "receivable_debts"
  ADD COLUMN IF NOT EXISTS "source" varchar(10) NOT NULL DEFAULT 'ENTERED',
  ADD COLUMN IF NOT EXISTS "cancel_reason" text,
  ADD COLUMN IF NOT EXISTS "branch_id" uuid REFERENCES "branches"("branch_id") ON DELETE SET NULL;

ALTER TABLE "receivable_debts" DROP CONSTRAINT IF EXISTS "receivable_debts_source_check";
ALTER TABLE "receivable_debts" ADD CONSTRAINT "receivable_debts_source_check"
  CHECK ("source" IN ('RULE', 'ENTERED'));

-- Phí trả trễ luôn do hệ thống tính, kể cả khoản có từ trước, nên không ai sửa hay hủy được
UPDATE "receivable_debts" SET "source" = 'RULE' WHERE "debt_type" = 'LATE_RETURN' AND "source" <> 'RULE';

-- 6. GIAO DỊCH: các cột cho hoàn tiền qua VNPAY (NV-03)
ALTER TABLE "payment_transactions"
  ADD COLUMN IF NOT EXISTS "provider_request_date" varchar(14),
  ADD COLUMN IF NOT EXISTS "refund_source_transaction_id" uuid REFERENCES "payment_transactions"("transaction_id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "refund_requested_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "provider_message" text;

-- 7. SỰ CỐ: thời điểm tìm lại xe đã chốt mất (NV-04)
ALTER TABLE "incident_reports"
  ADD COLUMN IF NOT EXISTS "vehicle_found_at" timestamptz;

-- 8. BIỂU PHÍ: phân loại, và giá riêng cho từng trạm (mỗi trạm một giá cho một mã)
ALTER TABLE "surcharge_policies"
  ADD COLUMN IF NOT EXISTS "category" varchar(20) NOT NULL DEFAULT 'DAMAGE';

ALTER TABLE "surcharge_policies" DROP CONSTRAINT IF EXISTS "surcharge_policies_category_check";
ALTER TABLE "surcharge_policies" ADD CONSTRAINT "surcharge_policies_category_check"
  CHECK ("category" IN ('ACCESSORY', 'CLEANING', 'DAMAGE'));

UPDATE "surcharge_policies" SET "category" = 'ACCESSORY'
WHERE "policy_code" IN ('HELMET_LOST', 'RAINCOAT_LOST', 'PHONE_HOLDER_LOST') AND "category" <> 'ACCESSORY';
UPDATE "surcharge_policies" SET "category" = 'CLEANING'
WHERE "policy_code" = 'HEAVY_DIRT_CLEANING' AND "category" <> 'CLEANING';

ALTER TABLE "surcharge_policies" DROP CONSTRAINT IF EXISTS "surcharge_policies_policy_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "uq_surcharge_policies_code_branch"
  ON "surcharge_policies"("policy_code", "branch_id") NULLS NOT DISTINCT;

-- PostgREST nạp lại schema để thấy cột và hàm mới
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- MIGRATION 021: CẤU HÌNH, NHẬT KÝ THAO TÁC, HẠN HỘ CHIẾU (NV-06)
-- Assigned to: SINH
-- Domain: ADMIN đổi được các tham số nghiệp vụ, và mỗi thao tác quan trọng để lại dòng nhật ký
--         ghi trong cùng transaction với thao tác đó.
--
-- 1. system_settings: một dòng duy nhất, mỗi tham số một cột, có giới hạn giá trị.
-- 2. audit_logs: ai làm gì, lúc nào, trước và sau. service_role chỉ được thêm và đọc.
-- 3. rental_agreements.late_grace_hours: số giờ ân hạn chép vào hợp đồng lúc tạo.
-- 4. customers.id_expiry_date: ngày hết hạn hộ chiếu.
-- 5. receivable_debts.incident_id: công nợ sinh từ biên bản sự cố nào, để tìm lại xe thì hủy hoặc hoàn đúng khoản.
-- 6. fn_apply_write_plan: ghi thêm bảng giá, biểu phí, cấu hình và nhật ký.
--
-- Chạy sau 020. Idempotent, chạy lại không đè cấu hình đã đổi.
-- PHẢI chạy TRƯỚC khi cập nhật backend: backend mới cần các bảng ở đây, backend cũ vẫn chạy đúng.
-- ============================================================================

-- 1. CẤU HÌNH
CREATE TABLE IF NOT EXISTS "system_settings" (
  "settings_id" smallint PRIMARY KEY DEFAULT 1 CHECK ("settings_id" = 1),
  "deposit_rate_percent" integer NOT NULL DEFAULT 30 CHECK ("deposit_rate_percent" BETWEEN 1 AND 100),
  "booking_hold_minutes" integer NOT NULL DEFAULT 15 CHECK ("booking_hold_minutes" BETWEEN 5 AND 1440),
  "buffer_days" integer NOT NULL DEFAULT 1 CHECK ("buffer_days" BETWEEN 0 AND 30),
  "late_grace_hours" integer NOT NULL DEFAULT 2 CHECK ("late_grace_hours" BETWEEN 0 AND 24),
  "overdue_incident_hours" integer NOT NULL DEFAULT 24 CHECK ("overdue_incident_hours" BETWEEN 1 AND 720),
  "debt_due_days" integer NOT NULL DEFAULT 7 CHECK ("debt_due_days" BETWEEN 1 AND 365),
  "traffic_fine_processing_fee" integer NOT NULL DEFAULT 0
    CHECK ("traffic_fine_processing_fee" BETWEEN 0 AND 10000000),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

INSERT INTO "system_settings" ("settings_id") VALUES (1) ON CONFLICT ("settings_id") DO NOTHING;

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.system_settings FROM anon, authenticated;
GRANT ALL ON TABLE public.system_settings TO service_role;

-- 2. NHẬT KÝ: tên và vai trò lưu tại thời điểm thao tác; actor_id để trống nghĩa là hệ thống tự làm
CREATE TABLE IF NOT EXISTS "audit_logs" (
  "log_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actor_id" uuid REFERENCES "staffs"("staff_id") ON DELETE RESTRICT,
  "actor_name" text NOT NULL,
  "actor_role" varchar(20),
  "action" varchar(50) NOT NULL,
  "entity_type" varchar(50) NOT NULL,
  "entity_id" text,
  "branch_id" uuid REFERENCES "branches"("branch_id") ON DELETE RESTRICT,
  "before_data" jsonb,
  "after_data" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON "audit_logs"("created_at" DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON "audit_logs"("entity_type", "entity_id");

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.audit_logs FROM anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.audit_logs TO service_role;

-- 3. ÂN HẠN TRẢ TRỄ CỦA TỪNG HỢP ĐỒNG
ALTER TABLE "rental_agreements" ADD COLUMN IF NOT EXISTS "late_grace_hours" integer NOT NULL DEFAULT 2
  CHECK ("late_grace_hours" BETWEEN 0 AND 24);

-- 4. HẠN HỘ CHIẾU
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "id_expiry_date" date;

-- 5. CÔNG NỢ CỦA BIÊN BẢN SỰ CỐ (NV-04)
ALTER TABLE "receivable_debts" ADD COLUMN IF NOT EXISTS "incident_id" uuid
  REFERENCES "incident_reports"("incident_id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_receivable_debts_incident ON "receivable_debts"("incident_id");

-- Khoản bồi thường mất xe đã ghi trước khi có cột này: nối theo hợp đồng, xe và số tiền
UPDATE "receivable_debts" d
SET "incident_id" = i."incident_id"
FROM "incident_reports" i
WHERE d."incident_id" IS NULL
  AND d."debt_type" = 'DAMAGE_COMPENSATION'
  AND i."status" = 'RESOLVED'
  AND i."resolution_type" = 'VEHICLE_LOST'
  AND i."vehicle_found_at" IS NULL
  AND d."agreement_id" = i."agreement_id"
  AND d."item_id" IS NOT DISTINCT FROM i."item_id"
  AND d."amount" = i."compensation_amount";

-- 6. GHI NGUYÊN TỬ: chép bản 019, chỉ thêm bốn bảng cuối danh sách
CREATE OR REPLACE FUNCTION public.fn_apply_write_plan(p_ops jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_allowed CONSTANT text[] := ARRAY[
    'rental_agreements',
    'rental_agreement_items',
    'vehicles',
    'receivable_debts',
    'payment_transactions',
    'customers',
    'incident_reports',
    'maintenance_records',
    'transfer_orders',
    'transfer_order_items',
    'rental_item_vehicle_history',
    'vehicle_models',
    'surcharge_policies',
    'system_settings',
    'audit_logs'
  ];
  v_op      jsonb;
  v_kind    text;
  v_table   text;
  v_values  jsonb;
  v_match   jsonb;
  v_cols    text;
  v_where   text;
  v_key     text;
  v_val     jsonb;
  v_conds   text[];
  v_sql     text;
  v_rows    integer;
  v_min     integer;
  v_row     jsonb;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF p_ops IS NULL OR jsonb_typeof(p_ops) <> 'array' THEN
    RAISE EXCEPTION 'WRITE_PLAN_INVALID: p_ops must be a JSON array';
  END IF;

  FOR v_op IN SELECT value FROM jsonb_array_elements(p_ops) LOOP
    v_kind := v_op->>'op';
    v_table := v_op->>'table';
    v_values := v_op->'values';

    IF v_table IS NULL OR NOT (v_table = ANY (c_allowed)) THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: table % is not allowed', v_table;
    END IF;
    IF v_values IS NULL OR jsonb_typeof(v_values) <> 'object' OR v_values = '{}'::jsonb THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: values must be a non-empty object';
    END IF;

    -- Mọi cột trong values phải là cột thật của bảng
    SELECT k INTO v_key
    FROM jsonb_object_keys(v_values) AS k
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = v_table AND c.column_name = k
    )
    LIMIT 1;
    IF v_key IS NOT NULL THEN
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: unknown column %.%', v_table, v_key;
    END IF;

    SELECT string_agg(quote_ident(k), ', ') INTO v_cols FROM jsonb_object_keys(v_values) AS k;

    IF v_kind = 'insert' THEN
      v_sql := format(
        'INSERT INTO public.%I AS t (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) RETURNING to_jsonb(t.*)',
        v_table, v_cols, v_cols, v_table
      );
      EXECUTE v_sql INTO v_row USING v_values;
      v_results := v_results || jsonb_build_array(v_row);

    ELSIF v_kind = 'update' THEN
      v_match := v_op->'match';
      IF v_match IS NULL OR jsonb_typeof(v_match) <> 'object' OR v_match = '{}'::jsonb THEN
        RAISE EXCEPTION 'WRITE_PLAN_INVALID: update on % needs a non-empty match', v_table;
      END IF;

      v_conds := ARRAY[]::text[];
      FOR v_key, v_val IN SELECT key, value FROM jsonb_each(v_match) LOOP
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_schema = 'public' AND c.table_name = v_table AND c.column_name = v_key
        ) THEN
          RAISE EXCEPTION 'WRITE_PLAN_INVALID: unknown match column %.%', v_table, v_key;
        END IF;

        IF jsonb_typeof(v_val) = 'null' THEN
          v_conds := v_conds || format('%I IS NULL', v_key);
        ELSIF jsonb_typeof(v_val) = 'object' AND v_val ? 'in' THEN
          v_conds := v_conds || format(
            '%I::text = ANY (ARRAY(SELECT jsonb_array_elements_text(%L::jsonb)))',
            v_key, v_val->'in'
          );
        ELSIF jsonb_typeof(v_val) = 'object' AND v_val ? 'neq' THEN
          v_conds := v_conds || format('%I::text IS DISTINCT FROM %L', v_key, v_val->>'neq');
        ELSE
          v_conds := v_conds || format('%I::text = %L', v_key, v_val #>> '{}');
        END IF;
      END LOOP;
      v_where := array_to_string(v_conds, ' AND ');

      v_sql := format(
        'UPDATE public.%I SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)) WHERE %s',
        v_table, v_cols, v_cols, v_table, v_where
      );
      EXECUTE v_sql USING v_values;
      GET DIAGNOSTICS v_rows = ROW_COUNT;

      v_min := COALESCE((v_op->>'min_rows')::integer, 0);
      IF v_rows < v_min THEN
        RAISE EXCEPTION 'WRITE_PLAN_GUARD: % on % matched % row(s), expected at least %',
          COALESCE(v_op->>'label', 'update'), v_table, v_rows, v_min;
      END IF;
      v_results := v_results || jsonb_build_array(jsonb_build_object('rows', v_rows));

    ELSE
      RAISE EXCEPTION 'WRITE_PLAN_INVALID: unsupported op %', v_kind;
    END IF;
  END LOOP;

  RETURN v_results;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_apply_write_plan(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_apply_write_plan(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_apply_write_plan(jsonb) TO service_role;

-- PostgREST nạp lại schema để thấy bảng, cột và hàm mới
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- MIGRATION 022: KHÁCH KHÔNG ĐƯỢC SỬA THẲNG BẢNG customers
-- Assigned to: SANG
-- Policy của 001 cho khách sửa mọi cột trong hồ sơ của mình. Gọi thẳng Supabase bằng token
-- đăng nhập là tự đặt được is_restricted = false và kyc_status = 'ORIGINAL_VERIFIED'.
-- Khách vẫn sửa hồ sơ qua backend (PUT /customers/:id), nơi chặn các cột này, và vẫn đọc được
-- hồ sơ của mình. Backend dùng service role nên không bị ảnh hưởng.
-- Idempotent, không đụng dữ liệu.
-- ============================================================================

DROP POLICY IF EXISTS "Customers can update their own profile" ON public.customers;

-- ============================================================================
-- MIGRATION 023: TÊN TRẠM, ĐỊA CHỈ VÀ MÔ TẢ XE BẰNG TIẾNG ANH (FE-WEB-03)
-- Web khách ở chế độ tiếng Anh đọc các cột *_en này; để trống thì hiện bản tiếng Việt.
-- Chạy trước khi cập nhật backend có FE-WEB-03. Backend cũ vẫn chạy đúng.
-- Idempotent: chỉ điền cho dữ liệu mẫu đang để trống, không đè nội dung nhóm đã nhập.
-- ============================================================================

ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS branch_name_en varchar(150);
ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS address_en text;
ALTER TABLE public.vehicle_models ADD COLUMN IF NOT EXISTS description_en text;

UPDATE public.branches b
SET branch_name_en = COALESCE(b.branch_name_en, v.name_en),
    address_en = COALESCE(b.address_en, v.address_en)
FROM (VALUES
  ('10000000-0000-4000-8000-000000000001'::uuid, 'Da Lat Intercity Bus Station', '01 To Hien Thanh, Ward 3, Da Lat, Lam Dong'),
  ('10000000-0000-4000-8000-000000000002'::uuid, 'Night Market - Da Lat Center', '18 Nguyen Thi Minh Khai, Ward 1, Da Lat, Lam Dong'),
  ('10000000-0000-4000-8000-000000000003'::uuid, 'Tuyen Lam Lake Tourist Area', 'Hoa Phuong Tim Street, Ward 4, Da Lat, Lam Dong')
) AS v(branch_id, name_en, address_en)
WHERE b.branch_id = v.branch_id;

UPDATE public.vehicle_models m
SET description_en = COALESCE(m.description_en, v.description_en)
FROM (VALUES
  ('30000000-0000-4000-8000-000000000001'::uuid, 'Vietnam''s most popular scooter: fuel-efficient, with roomy storage and a smart key.'),
  ('30000000-0000-4000-8000-000000000002'::uuid, 'Strong eSP+ engine and safe ABS brakes, comfortable on Da Lat''s slopes.'),
  ('30000000-0000-4000-8000-000000000003'::uuid, 'Sporty manual-clutch bike, great for cloud hunting in Cau Dat and climbing Ta Nung Pass.'),
  ('30000000-0000-4000-8000-000000000004'::uuid, 'Durable semi-automatic, easy on mountain passes and very fuel-efficient.'),
  ('30000000-0000-4000-8000-000000000005'::uuid, 'Premium electric scooter, smooth and quiet for rides around Xuan Huong Lake.')
) AS v(model_id, description_en)
WHERE m.model_id = v.model_id;

-- PostgREST nạp lại schema để thấy cột mới
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- MIGRATION 024: KHO ẢNH DÒNG XE
-- Admin chọn ảnh từ máy ở form Dòng xe, ảnh lưu vào kho `vehicle-images`. Kho này công khai vì
-- khách chưa đăng nhập cũng xem danh mục xe; tải lên thì chỉ qua link backend cấp cho ADMIN.
-- Supabase chung đã có sẵn kho này nhưng chưa giới hạn cỡ và loại file, nên cập nhật luôn.
-- Idempotent, không đụng ảnh đã có.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('vehicle-images', 'vehicle-images', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;
