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
