-- ============================================================================
-- MIGRATION 017: XỬ LÝ CẢNH BÁO SUPABASE SECURITY ADVISOR (BE3-19)
-- Assigned to: SANG
-- Nội dung:
--   1. Cố định search_path cho các hàm PostgreSQL chưa cố định (fix WARN: function_search_path_mutable).
--      (fn_apply_write_plan và fn_create_booking_locked đã đặt search_path = public, pg_temp từ trước.)
--   2. Thu hồi quyền EXECUTE trên public.rls_auto_enable() khỏi PUBLIC, anon, authenticated (nếu tồn tại).
--   3. Đảm bảo Row Level Security (RLS) được bật trên toàn bộ các bảng public.
--   4. Lưu ý Dashboard: bật "Leaked password protection" tại
--      Supabase Dashboard -> Authentication -> Providers / Attack Protection
--      (yêu cầu gói Supabase Pro; chưa áp dụng được trên gói Free).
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

-- Thu hồi quyền EXECUTE trên hàm rls_auto_enable() (do Supabase tự tạo trên một số project)
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- Đảm bảo RLS luôn bật trên toàn bộ bảng nghiệp vụ trong schema public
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
