-- ============================================================================
-- KIỂM TRA SUPABASE CHUNG (BE3-20) - CHỈ ĐỌC, KHÔNG GHI DỮ LIỆU
-- Dán vào Supabase Dashboard -> SQL Editor -> RUN.
-- Dòng nào có ok = false thì chạy migration / bước tương ứng ở cột "can_lam".
-- ============================================================================
WITH col AS (
  SELECT table_name || '.' || column_name AS name, is_nullable
  FROM information_schema.columns WHERE table_schema = 'public'
),
checks(thu_tu, hang_muc, ok, can_lam) AS (
  VALUES
    (3,  '003 surcharge_policies', to_regclass('public.surcharge_policies') IS NOT NULL, 'Chạy 003'),
    (4,  '004 đảo giao dịch', EXISTS (SELECT 1 FROM col WHERE name = 'payment_transactions.reason'), 'Chạy 004'),
    (5,  '005 phạt nguội', EXISTS (SELECT 1 FROM col WHERE name = 'receivable_debts.provider_violation_id'), 'Chạy 005'),
    (7,  '007 incident_reports', to_regclass('public.incident_reports') IS NOT NULL, 'Chạy 007'),
    (8,  '008 vehicle_gps', to_regclass('public.vehicle_gps') IS NOT NULL, 'Chạy 008'),
    (9,  '009 maintenance_records', to_regclass('public.maintenance_records') IS NOT NULL, 'Chạy 009'),
    (10, '010 GPS không đọc công khai',
         NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'vehicle_gps' AND policyname = 'Public read vehicle gps'),
         'Chạy 010_vehicle_gps_revoke_public_read'),
    (10, '010 trigger bảo dưỡng', to_regprocedure('public.fn_sync_vehicle_on_maintenance_change()') IS NOT NULL,
         'Chạy 010_maintenance_vehicle_sync_trigger'),
    (11, '011 bucket kyc-documents',
         EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'kyc-documents' AND NOT public), 'Chạy 011_kyc_documents_storage'),
    (12, '012 email_otps', to_regclass('public.email_otps') IS NOT NULL, 'Chạy 012'),
    (13, '011 + 013 fn_apply_write_plan có transfer_orders',
         EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_apply_write_plan' AND prosrc LIKE '%transfer_order_items%'),
         'Chạy 011_atomic_write_plan rồi 013'),
    (14, '014 fn_create_booking_locked',
         EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_create_booking_locked'), 'Chạy 014'),
    (15, '015 id_number được để trống',
         EXISTS (SELECT 1 FROM col WHERE name = 'customers.id_number' AND is_nullable = 'YES'), 'Chạy 015'),
    (15, '015 ba bucket ảnh riêng tư',
         (SELECT count(*) = 3 FROM storage.buckets
          WHERE id IN ('inspection-photos', 'incident-photos', 'evidence-photos') AND NOT public), 'Chạy 015'),
    (16, '016 tách phí và hạn VNPAY',
         (SELECT count(*) = 2 FROM col WHERE name IN ('rental_agreement_items.late_fee', 'payment_transactions.expires_at')),
         'Chạy 016'),
    (17, '017 hàm trigger cố định search_path',
         NOT EXISTS (
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public'
             AND p.proname IN ('update_updated_at_column', 'fn_auto_update_vehicle_location_on_return',
                               'fn_auto_update_vehicle_on_transfer_completed', 'fn_sync_vehicle_on_maintenance_change')
             AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%')
         ), 'Chạy 017'),
    (17, '017 RLS bật trên mọi bảng',
         NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity), 'Chạy 017'),
    (18, '018 trạng thái xe trước bảo dưỡng',
         EXISTS (SELECT 1 FROM col WHERE name = 'maintenance_records.previous_vehicle_status'), 'Chạy 018'),
    (19, '019 lịch sử đổi xe và write plan ghi được bảng này',
         to_regclass('public.rental_item_vehicle_history') IS NOT NULL
         AND pg_get_functiondef('public.fn_apply_write_plan(jsonb)'::regprocedure) LIKE '%rental_item_vehicle_history%',
         'Chạy 019'),
    (20, '020 trả xe từng chiếc và đặt xe ghi được khoản hoàn',
         EXISTS (SELECT 1 FROM col WHERE name = 'rental_agreements.lock_version')
         AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_create_booking_locked' AND prosrc LIKE '%payment_transactions%'),
         'Chạy 020'),
    (21, '021 cấu hình, nhật ký, hạn hộ chiếu và công nợ sự cố',
         (SELECT count(*) = 1 FROM pg_proc WHERE proname = 'fn_apply_write_plan' AND prosrc LIKE '%audit_logs%')
         AND to_regclass('public.system_settings') IS NOT NULL
         AND (SELECT count(*) = 3 FROM col WHERE name IN ('rental_agreements.late_grace_hours', 'customers.id_expiry_date',
                                                          'receivable_debts.incident_id')),
         'Chạy 021'),
    (22, '022 khách không sửa thẳng được bảng customers',
         NOT EXISTS (SELECT 1 FROM pg_policies
                     WHERE schemaname = 'public' AND tablename = 'customers' AND cmd IN ('UPDATE', 'ALL')),
         'Chạy 022'),
    (23, '023 tên trạm, địa chỉ, mô tả xe bằng tiếng Anh',
         (SELECT count(*) = 3 FROM col WHERE name IN ('branches.branch_name_en', 'branches.address_en',
                                                          'vehicle_models.description_en')),
         'Chạy 023'),
    (24, '024 kho ảnh dòng xe vehicle-images',
         EXISTS (SELECT 1 FROM storage.buckets
                 WHERE id = 'vehicle-images' AND public AND 'image/webp' = ANY (allowed_mime_types)),
         'Chạy 024'),
    (90, 'Dữ liệu: có ADMIN đang hoạt động',
         EXISTS (SELECT 1 FROM public.staffs WHERE role = 'ADMIN' AND status = 'ACTIVE'), 'Database/README.md mục 5'),
    (91, 'Dữ liệu: đủ 3 chi nhánh mẫu',
         (SELECT count(*) = 3 FROM public.branches
          WHERE branch_id::text LIKE '10000000-0000-4000-8000-00000000000%' AND status = 'ACTIVE'),
         'Chạy supabase_sync_and_seed.sql'),
    (92, 'Dữ liệu: chi nhánh mẫu nào cũng có MANAGER và STAFF',
         (SELECT count(DISTINCT (branch_id, role)) = 6 FROM public.staffs
          WHERE branch_id::text LIKE '10000000-0000-4000-8000-00000000000%'
            AND role IN ('MANAGER', 'STAFF') AND status = 'ACTIVE'),
         'npm run seed:accounts --workspace=Backend -- --apply'),
    (93, 'Dữ liệu: chi nhánh mẫu nào cũng có xe AVAILABLE',
         (SELECT count(DISTINCT current_branch_id) = 3 FROM public.vehicles
          WHERE current_branch_id::text LIKE '10000000-0000-4000-8000-00000000000%' AND status = 'AVAILABLE'),
         'Chạy supabase_sync_and_seed.sql hoặc trả xe về bãi')
)
SELECT hang_muc, ok, CASE WHEN ok THEN '' ELSE can_lam END AS can_lam
FROM checks
ORDER BY ok, thu_tu, hang_muc;
