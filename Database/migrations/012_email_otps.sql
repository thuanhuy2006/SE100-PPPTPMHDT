-- ============================================================================
-- MIGRATION 012: MÃ OTP XÁC THỰC QUA EMAIL
-- Domain: Xác thực email khi đăng ký tài khoản khách hàng & đặt lại mật khẩu.
--
-- * Chỉ lưu hash SHA-256 của mã, không lưu mã gốc.
-- * Mỗi lần gửi tạo 1 dòng; Backend dùng dòng mới nhất chưa dùng (consumed_at IS NULL).
-- * Không có policy nào => chỉ Backend (SUPABASE_SERVICE_ROLE_KEY) đọc/ghi được.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "email_otps" (
  "otp_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "email" varchar(255) NOT NULL,
  "purpose" varchar(20) NOT NULL CHECK ("purpose" IN ('REGISTER', 'RESET_PASSWORD')),
  "code_hash" char(64) NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "consumed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_email_otps_lookup"
  ON "email_otps" ("email", "purpose", "created_at" DESC);

ALTER TABLE "email_otps" ENABLE ROW LEVEL SECURITY;
