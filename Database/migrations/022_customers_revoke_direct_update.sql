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
