-- ============================================================================
-- MIGRATION 004: PAYMENT REVERSAL (GIAO DỊCH ĐẢO)
-- Issue: BE2-07
-- Domain: Manager/Admin hủy giao dịch nhập sai tại quầy bằng giao dịch đảo,
--         không xóa cứng bản ghi gốc (chuẩn kế toán).
-- ============================================================================

-- 1. Bổ sung loại giao dịch REVERSAL
ALTER TABLE "payment_transactions"
  DROP CONSTRAINT IF EXISTS "payment_transactions_transaction_type_check";

ALTER TABLE "payment_transactions"
  ADD CONSTRAINT "payment_transactions_transaction_type_check"
  CHECK ("transaction_type" IN ('DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT', 'REFUND', 'REVERSAL'));

-- 2. Lý do & người tạo giao dịch (bắt buộc với REVERSAL)
ALTER TABLE "payment_transactions"
  ADD COLUMN IF NOT EXISTS "reason" text,
  ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL;

-- 3. Mỗi giao dịch gốc chỉ được đảo đúng 1 lần
CREATE UNIQUE INDEX IF NOT EXISTS "uq_payment_reversal_once"
  ON "payment_transactions"("related_transaction_id")
  WHERE "transaction_type" = 'REVERSAL';

CREATE INDEX IF NOT EXISTS "idx_payments_created_at"
  ON "payment_transactions"("created_at");
