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
