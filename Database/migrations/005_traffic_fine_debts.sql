-- ============================================================================
-- MIGRATION 005: TRAFFIC FINE AUTO-SYNC (PHẠT NGUỘI TỰ ĐỘNG)
-- Issue: BE2-06
-- Domain: Lưu mã vi phạm từ nguồn tra cứu để chống tạo công nợ TRAFFIC_FINE trùng lặp.
-- ============================================================================

ALTER TABLE "receivable_debts"
  ADD COLUMN IF NOT EXISTS "provider_violation_id" varchar(150),
  ADD COLUMN IF NOT EXISTS "violated_at" timestamptz;

-- Một vi phạm từ nguồn tra cứu chỉ sinh đúng 1 công nợ
CREATE UNIQUE INDEX IF NOT EXISTS "uq_debts_provider_violation"
  ON "receivable_debts"("provider_violation_id")
  WHERE "provider_violation_id" IS NOT NULL;

-- Phục vụ cron quét nợ quá hạn
CREATE INDEX IF NOT EXISTS "idx_debts_status_due_date"
  ON "receivable_debts"("status", "due_date");
