-- ============================================================================
-- MIGRATION 016: OPERATIONS, PAYMENTS & SCHEDULER HARDENING
-- Assigned to: TRẠNG
-- Issues: BE2-11, BE2-13, BE2-15, BE2-18
-- Domain:
--   - BE2-11: Private Storage bucket `inspection-photos` cho ảnh giao/nhận xe
--   - BE2-13: Hạn link thanh toán VNPAY (`expires_at`) & chống trùng yêu cầu hoàn tiền
--   - BE2-15: Tách phí vệ sinh, phụ kiện, hư hại, trễ hạn & lưu chữ ký giao/nhận hai bên
--   - BE2-18: Chuẩn hóa lý do hủy `DEPOSIT_EXPIRED` cho đơn hết hạn giữ chỗ
-- ============================================================================

-- 1. BE2-11: Private Storage bucket cho ảnh biên bản giao/nhận xe (tải lên/xem qua Signed URL)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'inspection-photos',
  'inspection-photos',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 2. BE2-15: Tách rõ các khoản phụ thu khi nhận xe (chỉ hư hại thực sự mới chuyển bảo dưỡng)
ALTER TABLE "rental_agreement_items"
  ADD COLUMN IF NOT EXISTS "late_fee" numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "damage_fee" numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "accessory_fee" numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "cleaning_fee" numeric(12,2) NOT NULL DEFAULT 0;

-- 3. BE2-15: Lưu chữ ký giao nhận xe của khách hàng và nhân viên trạm
ALTER TABLE "rental_agreements"
  ADD COLUMN IF NOT EXISTS "checkout_customer_signature" text,
  ADD COLUMN IF NOT EXISTS "checkout_staff_signature" text,
  ADD COLUMN IF NOT EXISTS "checkin_customer_signature" text,
  ADD COLUMN IF NOT EXISTS "checkin_staff_signature" text;

-- 4. BE2-13: Lưu hạn link VNPAY & chống sinh trùng phiếu hoàn tiền cho cùng 1 giao dịch thu trễ
ALTER TABLE "payment_transactions"
  ADD COLUMN IF NOT EXISTS "expires_at" timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_payment_refund_once"
  ON "payment_transactions"("related_transaction_id")
  WHERE "transaction_type" = 'REFUND' AND "related_transaction_id" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_payments_pending_vnpay"
  ON "payment_transactions"("payment_method", "status", "expires_at")
  WHERE "payment_method" = 'VNPAY' AND "status" = 'PENDING';

-- 5. BE2-18: Đồng bộ lý do hủy DEPOSIT_EXPIRED cho các đơn cũ bị cron tự hủy do quá hạn giữ chỗ
UPDATE "rental_agreements"
SET "cancel_reason" = 'DEPOSIT_EXPIRED'
WHERE "status" = 'CANCELLED'
  AND ("cancel_reason" IS NULL OR "cancel_reason" = 'CUSTOMER_CANCELLED')
  AND "note" ILIKE '%15-minute deposit window expired%';

-- PostgREST nạp lại schema để thấy cột mới
NOTIFY pgrst, 'reload schema';
