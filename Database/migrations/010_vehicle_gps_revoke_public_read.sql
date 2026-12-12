-- ============================================================================
-- MIGRATION 010: THU HỒI QUYỀN ĐỌC CÔNG KHAI BẢNG vehicle_gps
-- Issue: BE1-07 (sửa lỗ hổng bảo mật)
-- Domain: Vị trí GPS của đội xe là dữ liệu vận hành nội bộ. Policy "Public read
--         vehicle gps" (migration 008, USING (true)) cho phép bất kỳ ai có anon key
--         đọc tọa độ mọi xe qua Supabase REST.
--
-- Sau migration này:
--   * RLS vẫn bật, không còn policy SELECT nào cho anon / authenticated
--     => client dùng anon key hoặc JWT người dùng không đọc được bảng này.
--   * Backend NestJS dùng SUPABASE_SERVICE_ROLE_KEY (bỏ qua RLS) và tự giới hạn
--     theo chi nhánh qua các API /vehicles/gps (ADMIN / MANAGER / STAFF).
--   * Cùng mô hình với bảng maintenance_records (migration 009).
-- ============================================================================

ALTER TABLE "vehicle_gps" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read vehicle gps" ON "vehicle_gps";
