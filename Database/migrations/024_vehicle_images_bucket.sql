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
