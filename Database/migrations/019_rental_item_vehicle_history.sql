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
