-- ============================================================================
-- MIGRATION 015: CHO PHÉP TRỐNG CCCD/GPLX & BỔ SUNG 3 KHO ẢNH STORAGE PRIVATE
-- Assigned to: SANG (BE3-10, BE3-11)
-- ============================================================================

-- 1. [BE3-10] Cho phép id_number là NULL khi khách mới đăng ký chưa nộp giấy tờ KYC
ALTER TABLE "customers"
  ALTER COLUMN "id_number" DROP NOT NULL;

-- Dọn sạch số CCCD / GPLX giả mà logic đăng ký cũ đã tự điền
UPDATE "customers"
SET "id_number" = NULL
WHERE "id_number" = '079201000999';

UPDATE "customers"
SET "license_number" = NULL
WHERE "license_number" = 'A1-9999888';

-- 2. [BE3-11] Đảm bảo 3 kho ảnh nghiệp vụ còn thiếu tồn tại ở chế độ private (public = false)
-- Backend dùng SUPABASE_SERVICE_ROLE_KEY thông qua StorageService để cấp signed upload/view URL.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('inspection-photos', 'inspection-photos', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('incident-photos',   'incident-photos',   false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('evidence-photos',   'evidence-photos',   false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Đảm bảo kho kyc-documents cũng tồn tại (idempotent nếu chạy độc lập)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kyc-documents', 'kyc-documents', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
