-- ============================================================================
-- MIGRATION 011: BUCKET STORAGE RIÊNG TƯ CHO ẢNH GIẤY TỜ KYC
-- Issue: FE-CLIENT-06 (upload ảnh CCCD / Hộ chiếu / GPLX thật)
-- Domain: Ảnh giấy tờ tùy thân là dữ liệu nhạy cảm => bucket private, không public read.
--
-- Sau migration này:
--   * Khách đăng nhập (JWT Supabase) chỉ upload / đọc / ghi đè file trong thư mục
--     `kyc-documents/<auth.uid()>/...` của chính mình.
--   * Cột customers.*_image_url lưu object path (vd: `<uid>/id_front-1700000000.jpg`).
--   * Backend / Admin dùng SUPABASE_SERVICE_ROLE_KEY (bỏ qua RLS) để tạo signed URL khi duyệt KYC.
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
