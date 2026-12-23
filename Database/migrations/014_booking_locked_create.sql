-- ============================================================================
-- MIGRATION 014: LOCKED BOOKING CREATION (fn_create_booking_locked) - BE1-09
-- Domain: Tạo đơn đặt xe (hợp đồng + hạng mục + giữ xe) trong MỘT transaction, có
--         khóa theo (chi nhánh nhận, dòng xe), để hai khách đặt cùng lúc không cùng
--         nhận chiếc xe cuối cùng.
--
-- Cách hoạt động:
-- 1. Backend tính số chỗ còn trống của từng dòng xe từ một lần đọc dữ liệu
--    ("snapshot") và gửi kèm danh sách hợp đồng đã thấy trong lần đọc đó.
-- 2. Hàm khóa pg_advisory_xact_lock theo từng (chi nhánh, dòng xe), theo thứ tự cố
--    định để không bị deadlock. Các yêu cầu đặt cùng dòng xe tại cùng chi nhánh
--    chạy lần lượt.
-- 3. Trong khóa, hàm đếm các hạng mục MỚI (thuộc hợp đồng backend chưa thấy) cạnh
--    tranh cùng khung giờ. Nếu số mới + số xe yêu cầu vượt số chỗ còn trống mà
--    backend đã tính thì RAISE 'BOOKING_SLOT_TAKEN' (backend trả 409) và không ghi gì.
-- 4. Nếu còn chỗ, hàm chạy kế hoạch ghi qua fn_apply_write_plan (migration 011):
--    thêm hợp đồng, thêm hạng mục, giữ xe (nếu chọn xe ngay). Một bước lỗi thì
--    rollback toàn bộ.
--
-- Chạy sau 011_atomic_write_plan.sql. Backend vẫn chạy khi chưa áp migration này
-- (ghi bằng fn_apply_write_plan, nguyên tử nhưng KHÔNG có khóa chống đặt trùng).
-- Chỉ service_role (backend) được gọi.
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
      AND i.status <> 'CANCELLED'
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

-- PostgREST nạp lại schema để thấy hàm mới
NOTIFY pgrst, 'reload schema';
