-- ============================================================================
-- DỰ ÁN DỊCH VỤ CHO THUÊ XE MÁY - DATABASE SCHEMA (SUPABASE / POSTGRESQL)
-- ============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Function tự động cập nhật timestamp updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 2. CÁC BẢNG DỮ LIỆU CHÍNH (TABLES)
-- ============================================================================

-- 2.1. CHI NHÁNH / ĐIỂM THUÊ XE
CREATE TABLE IF NOT EXISTS "branches" (
  "branch_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "branch_name" varchar(150) NOT NULL,
  "address" text NOT NULL,
  "phone" varchar(20),
  "max_capacity" int NOT NULL DEFAULT 50,
  "target_capacity_rate" numeric(5,2) NOT NULL DEFAULT 85.00,
  "status" varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.2. KHÁCH HÀNG (Liên kết với Supabase Auth qua auth.users)
CREATE TABLE IF NOT EXISTS "customers" (
  "customer_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  "full_name" varchar(150) NOT NULL,
  "phone" varchar(20) UNIQUE NOT NULL,
  "email" varchar(150),
  "address" text,
  "id_type" varchar(20) NOT NULL DEFAULT 'CCCD' CHECK (id_type IN ('CCCD', 'PASSPORT')),
  "id_number" varchar(50) NOT NULL,
  "id_front_image_url" text,                                          -- Ảnh mặt trước CCCD / Trang thông tin Passport
  "id_back_image_url" text,                                           -- Ảnh mặt sau CCCD (để NULL nếu là Passport)
  "license_number" varchar(50),                                       -- Bằng lái xe A1 / A2
  "license_image_url" text,                                           -- Ảnh bằng lái xe
  "is_restricted" boolean NOT NULL DEFAULT false,                     -- Khách có lịch sử vi phạm/bùng nợ
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.3. NHÂN VIÊN VẬN HÀNH (Đăng nhập qua Supabase Auth)
CREATE TABLE IF NOT EXISTS "staffs" (
  "staff_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "branches"("branch_id") ON DELETE SET NULL,
  "full_name" varchar(150) NOT NULL,
  "phone" varchar(20) UNIQUE NOT NULL,
  "email" varchar(150) UNIQUE,
  "role" varchar(20) NOT NULL DEFAULT 'STAFF' CHECK (role IN ('ADMIN', 'MANAGER', 'STAFF')),
  "status" varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.4. DÒNG XE MÁY (Model)
CREATE TABLE IF NOT EXISTS "vehicle_models" (
  "model_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "model_name" varchar(150) NOT NULL,                                 -- VD: Honda Vision, Yamaha Exciter 155, Wave Alpha
  "brand" varchar(100) NOT NULL,                                      -- Honda, Yamaha, Piaggio, VinFast...
  "vehicle_type" varchar(20) NOT NULL CHECK (vehicle_type IN ('SCOOTER', 'SEMI_AUTOMATIC', 'MANUAL_CLUTCH', 'ELECTRIC')), -- Xe ga, xe số, tay côn, xe điện
  "displacement" int,                                                 -- Dung tích xi lanh (50, 110, 125, 150cc...)
  "daily_rent_price" numeric(12,2) NOT NULL,                          -- Giá thuê theo ngày
  "thumbnail_url" text,                                               -- Ảnh đại diện dòng xe
  "description" text,
  "status" varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.5. TỪNG XE MÁY VẬT LÝ CỤ THỂ
CREATE TABLE IF NOT EXISTS "vehicles" (
  "vehicle_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "model_id" uuid NOT NULL REFERENCES "vehicle_models"("model_id") ON DELETE RESTRICT,
  "current_branch_id" uuid NOT NULL REFERENCES "branches"("branch_id") ON DELETE RESTRICT,
  "license_plate" varchar(20) UNIQUE NOT NULL,                        -- Biển số xe máy (VD: 59-X3 123.45)
  "odometer" int NOT NULL DEFAULT 0,
  "insurance_expiry_date" date,                                       -- Hạn bảo hiểm TNDS bắt buộc
  "status" varchar(20) NOT NULL DEFAULT 'AVAILABLE' 
      CHECK (status IN ('AVAILABLE', 'RESERVED', 'RENTED', 'MAINTENANCE', 'IN_TRANSIT', 'CLEANING', 'DECOMMISSIONED')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.6. KHUYẾN MÃI
CREATE TABLE IF NOT EXISTS "promotions" (
  "promotion_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" varchar(50) UNIQUE NOT NULL,
  "discount_type" varchar(20) NOT NULL CHECK (discount_type IN ('PERCENTAGE', 'FIXED_AMOUNT')),
  "discount_value" numeric(12,2) NOT NULL,
  "max_discount_amount" numeric(12,2),
  "min_rental_amount" numeric(12,2) DEFAULT 0,
  "usage_limit" int,
  "used_count" int NOT NULL DEFAULT 0,
  "start_date" date NOT NULL,
  "end_date" date NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'DISABLED')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_promo_dates CHECK (end_date >= start_date)
);

-- 2.7. HỢP ĐỒNG THUÊ XE MÁY
CREATE TABLE IF NOT EXISTS "rental_agreements" (
  "agreement_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "customer_id" uuid NOT NULL REFERENCES "customers"("customer_id") ON DELETE RESTRICT,
  "pickup_branch_id" uuid NOT NULL REFERENCES "branches"("branch_id") ON DELETE RESTRICT,
  "return_branch_id" uuid NOT NULL REFERENCES "branches"("branch_id") ON DELETE RESTRICT,
  "promotion_id" uuid REFERENCES "promotions"("promotion_id") ON DELETE SET NULL,
  "expected_pickup_at" timestamptz NOT NULL,
  "expected_return_at" timestamptz NOT NULL,
  "total_rental_amount" numeric(12,2) NOT NULL DEFAULT 0,             -- Tổng tiền thuê xe dự tính
  "discount_amount" numeric(12,2) NOT NULL DEFAULT 0,                 -- Số tiền giảm giá
  "deposit_amount" numeric(12,2) NOT NULL DEFAULT 0,                  -- Tiền cọc giữ xe đã đóng lúc booking
  "remaining_amount" numeric(12,2) NOT NULL DEFAULT 0,                -- Tiền thuê còn lại phải đóng lúc nhận xe (= total - discount - deposit)
  "payment_status" varchar(30) NOT NULL DEFAULT 'UNPAID'
      CHECK (payment_status IN ('UNPAID', 'DEPOSITED', 'FULLY_PAID')), -- Trạng thái thanh toán tiền thuê
  "status" varchar(30) NOT NULL DEFAULT 'PENDING_DEPOSIT' 
      CHECK (status IN ('PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED')),
  "booking_expires_at" timestamptz,                                   -- Hạn thanh toán tiền cọc booking
  "note" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_rental_dates CHECK (expected_return_at > expected_pickup_at)
);

-- 2.8. CHI TIẾT XE THUÊ VÀ PHỤ KIỆN BÀN GIAO
CREATE TABLE IF NOT EXISTS "rental_agreement_items" (
  "item_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "agreement_id" uuid NOT NULL REFERENCES "rental_agreements"("agreement_id") ON DELETE CASCADE,
  "model_id" uuid NOT NULL REFERENCES "vehicle_models"("model_id") ON DELETE RESTRICT,
  "vehicle_id" uuid REFERENCES "vehicles"("vehicle_id") ON DELETE SET NULL,
  "daily_price" numeric(12,2) NOT NULL,
  "rental_days" int NOT NULL CHECK (rental_days > 0),
  "discount_amount" numeric(12,2) NOT NULL DEFAULT 0,
  "accessories" jsonb DEFAULT '[{"name": "Mũ bảo hiểm", "quantity": 2}, {"name": "Áo mưa", "quantity": 1}, {"name": "Giá đỡ điện thoại", "quantity": 1}]'::jsonb, -- Phụ kiện bàn giao
  "status" varchar(20) NOT NULL DEFAULT 'RESERVED' 
      CHECK (status IN ('RESERVED', 'CHECKED_OUT', 'CHECKED_IN', 'CANCELLED')),
  "checkout_odometer" int,
  "checkin_odometer" int,
  "checkout_condition" text,                                          -- Ghi chú tình trạng xe lúc bàn giao
  "checkin_condition" text,                                           -- Ghi chú tình trạng xe lúc nhận lại
  "checkout_photos" jsonb DEFAULT '[]'::jsonb,                        -- Ảnh 4 góc xe lúc bàn giao
  "checkin_photos" jsonb DEFAULT '[]'::jsonb,                         -- Ảnh lúc nhận lại xe
  "checkout_staff_id" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL,
  "checkin_staff_id" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL,
  "actual_pickup_at" timestamptz,
  "actual_return_at" timestamptz,
  "penalty_amount" numeric(12,2) NOT NULL DEFAULT 0,                  -- Phí phát sinh (mất nón, bể gương, trầy xước, trễ hạn)
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.9. CÔNG NỢ PHẢI THU (Khoản phát sinh khi trả xe nếu chưa quyết toán tại chỗ)
CREATE TABLE IF NOT EXISTS "receivable_debts" (
  "debt_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "customer_id" uuid NOT NULL REFERENCES "customers"("customer_id") ON DELETE RESTRICT,
  "agreement_id" uuid REFERENCES "rental_agreements"("agreement_id") ON DELETE SET NULL,
  "item_id" uuid REFERENCES "rental_agreement_items"("item_id") ON DELETE SET NULL,
  "debt_type" varchar(30) NOT NULL 
      CHECK (debt_type IN ('DAMAGE_COMPENSATION', 'LOST_ACCESSORY', 'LATE_RETURN', 'TRAFFIC_FINE', 'OTHER')),
  "amount" numeric(12,2) NOT NULL,
  "due_date" date,
  "description" text,
  "evidence_url" text,
  "status" varchar(20) NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PAID', 'CANCELLED')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.10. GIAO DỊCH DÒNG TIỀN (Thanh toán cọc, tiền thuê, phí phát sinh)
CREATE TABLE IF NOT EXISTS "payment_transactions" (
  "transaction_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "agreement_id" uuid REFERENCES "rental_agreements"("agreement_id") ON DELETE SET NULL,
  "debt_id" uuid REFERENCES "receivable_debts"("debt_id") ON DELETE SET NULL,
  "branch_id" uuid REFERENCES "branches"("branch_id") ON DELETE SET NULL,
  "transaction_type" varchar(30) NOT NULL 
      CHECK (transaction_type IN ('DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT', 'REFUND')),
  "payment_method" varchar(20) NOT NULL 
      CHECK (payment_method IN ('CASH', 'BANK_TRANSFER', 'VNPAY')),
  "amount" numeric(12,2) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'PENDING' 
      CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED', 'CANCELLED')),
  "provider_transaction_id" varchar(150) UNIQUE,
  "related_transaction_id" uuid REFERENCES "payment_transactions"("transaction_id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.11. ĐIỀU CHUYỂN XE MÁY GIỮA CÁC CHI NHÁNH
CREATE TABLE IF NOT EXISTS "transfer_orders" (
  "transfer_order_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "from_branch_id" uuid NOT NULL REFERENCES "branches"("branch_id") ON DELETE RESTRICT,
  "to_branch_id" uuid NOT NULL REFERENCES "branches"("branch_id") ON DELETE RESTRICT,
  "created_by" uuid NOT NULL REFERENCES "staffs"("staff_id") ON DELETE RESTRICT,
  "approved_by" uuid REFERENCES "staffs"("staff_id") ON DELETE SET NULL,
  "status" varchar(20) NOT NULL DEFAULT 'PENDING' 
      CHECK (status IN ('PENDING', 'APPROVED', 'IN_TRANSIT', 'COMPLETED', 'CANCELLED')),
  "note" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "approved_at" timestamptz,
  "completed_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- 2.12. CHI TIẾT XE ĐIỀU CHUYỂN
CREATE TABLE IF NOT EXISTS "transfer_order_items" (
  "transfer_item_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "transfer_order_id" uuid NOT NULL REFERENCES "transfer_orders"("transfer_order_id") ON DELETE CASCADE,
  "vehicle_id" uuid NOT NULL REFERENCES "vehicles"("vehicle_id") ON DELETE RESTRICT,
  "odometer_at_dispatch" int,
  "odometer_at_receipt" int,
  "status" varchar(20) NOT NULL DEFAULT 'PLANNED' 
      CHECK (status IN ('PLANNED', 'DISPATCHED', 'RECEIVED', 'CANCELLED')),
  "dispatched_at" timestamptz,
  "received_at" timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_transfer_order_vehicle 
ON "transfer_order_items" ("transfer_order_id", "vehicle_id");

-- ============================================================================
-- 3. CHỈ MỤC TỐI ƯU HIỆU NĂNG (INDEXES)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_customers_phone ON "customers"("phone");
CREATE INDEX IF NOT EXISTS idx_customers_user_id ON "customers"("user_id");
CREATE INDEX IF NOT EXISTS idx_vehicles_model ON "vehicles"("model_id");
CREATE INDEX IF NOT EXISTS idx_vehicles_branch_status ON "vehicles"("current_branch_id", "status");
CREATE INDEX IF NOT EXISTS idx_agreements_customer ON "rental_agreements"("customer_id");
CREATE INDEX IF NOT EXISTS idx_agreements_status ON "rental_agreements"("status");
CREATE INDEX IF NOT EXISTS idx_agreement_items_agreement ON "rental_agreement_items"("agreement_id");
CREATE INDEX IF NOT EXISTS idx_agreement_items_vehicle ON "rental_agreement_items"("vehicle_id");
CREATE INDEX IF NOT EXISTS idx_payments_agreement ON "payment_transactions"("agreement_id");
CREATE INDEX IF NOT EXISTS idx_debts_customer ON "receivable_debts"("customer_id");

-- ============================================================================
-- 4. TRIGGERS TỰ ĐỘNG CẬP NHẬT updated_at
-- ============================================================================
CREATE TRIGGER trg_branches_updated_at BEFORE UPDATE ON "branches" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON "customers" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_staffs_updated_at BEFORE UPDATE ON "staffs" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_models_updated_at BEFORE UPDATE ON "vehicle_models" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_vehicles_updated_at BEFORE UPDATE ON "vehicles" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_agreements_updated_at BEFORE UPDATE ON "rental_agreements" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_agreement_items_updated_at BEFORE UPDATE ON "rental_agreement_items" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON "payment_transactions" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_debts_updated_at BEFORE UPDATE ON "receivable_debts" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_transfer_orders_updated_at BEFORE UPDATE ON "transfer_orders" FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 4.2. TRIGGERS TỰ ĐỘNG CẬP NHẬT VỊ TRÍ VÀ TRẠNG THÁI XE
-- Khi hoàn tất trả xe: Đổi vị trí xe sang trạm mới và chuyển trạng thái sang CLEANING (chờ vệ sinh/kiểm tra)
CREATE OR REPLACE FUNCTION fn_auto_update_vehicle_location_on_return()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'COMPLETED' AND OLD.status != 'COMPLETED' THEN
        UPDATE "vehicles"
        SET 
            "current_branch_id" = NEW.return_branch_id,
            "status" = 'CLEANING'
        WHERE "vehicle_id" IN (
            SELECT "vehicle_id" 
            FROM "rental_agreement_items" 
            WHERE "agreement_id" = NEW.agreement_id AND "vehicle_id" IS NOT NULL
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_auto_update_vehicle_location
AFTER UPDATE ON "rental_agreements"
FOR EACH ROW EXECUTE FUNCTION fn_auto_update_vehicle_location_on_return();

-- Khi hoàn tất điều chuyển xe: Cập nhật xe sang chi nhánh đích và sẵn sàng cho thuê (AVAILABLE)
CREATE OR REPLACE FUNCTION fn_auto_update_vehicle_on_transfer_completed()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'COMPLETED' AND OLD.status != 'COMPLETED' THEN
        UPDATE "vehicles"
        SET 
            "current_branch_id" = NEW.to_branch_id,
            "status" = 'AVAILABLE'
        WHERE "vehicle_id" IN (
            SELECT "vehicle_id" 
            FROM "transfer_order_items" 
            WHERE "transfer_order_id" = NEW.transfer_order_id
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_auto_update_vehicle_transfer
AFTER UPDATE ON "transfer_orders"
FOR EACH ROW EXECUTE FUNCTION fn_auto_update_vehicle_on_transfer_completed();

-- ============================================================================
-- 5. BẬT ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE "branches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staffs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vehicle_models" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vehicles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "promotions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rental_agreements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rental_agreement_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "receivable_debts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transfer_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transfer_order_items" ENABLE ROW LEVEL SECURITY;

-- 5.1. Policies cơ bản cho bảng công khai
CREATE POLICY "Public read branches" ON "branches" FOR SELECT USING (status = 'ACTIVE');
CREATE POLICY "Public read vehicle models" ON "vehicle_models" FOR SELECT USING (status = 'ACTIVE');
CREATE POLICY "Public read available vehicles" ON "vehicles" FOR SELECT USING (status = 'AVAILABLE');
CREATE POLICY "Public read promotions" ON "promotions" FOR SELECT USING (status = 'ACTIVE');

-- 5.2. Policies cho khách hàng (đã đăng nhập qua Supabase Auth)
CREATE POLICY "Customers can view their own profile" 
ON "customers" FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Customers can update their own profile" 
ON "customers" FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Customers can view their own rental agreements" 
ON "rental_agreements" FOR SELECT 
USING (customer_id IN (SELECT customer_id FROM "customers" WHERE user_id = auth.uid()));

CREATE POLICY "Customers can view their own rental items" 
ON "rental_agreement_items" FOR SELECT 
USING (agreement_id IN (
    SELECT agreement_id FROM "rental_agreements" ra 
    JOIN "customers" c ON ra.customer_id = c.customer_id 
    WHERE c.user_id = auth.uid()
));

CREATE POLICY "Customers can view their own debts" 
ON "receivable_debts" FOR SELECT 
USING (customer_id IN (SELECT customer_id FROM "customers" WHERE user_id = auth.uid()));

CREATE POLICY "Customers can view their own transactions" 
ON "payment_transactions" FOR SELECT 
USING (agreement_id IN (
    SELECT agreement_id FROM "rental_agreements" ra 
    JOIN "customers" c ON ra.customer_id = c.customer_id 
    WHERE c.user_id = auth.uid()
));
