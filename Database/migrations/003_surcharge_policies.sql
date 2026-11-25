-- ============================================================================
-- MIGRATION 003: SURCHARGE POLICIES & PENALTY RATES MANAGEMENT
-- Domain: Admin-managed configurable surcharges for late return, damages, and accessories
-- ============================================================================

CREATE TABLE IF NOT EXISTS "surcharge_policies" (
    "policy_id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "policy_code" varchar(50) UNIQUE NOT NULL,
    "policy_name" varchar(150) NOT NULL,
    "charge_type" varchar(30) NOT NULL DEFAULT 'FIXED_AMOUNT',
    "amount" numeric(12,2) NOT NULL DEFAULT 0,
    "branch_id" uuid REFERENCES "branches"("branch_id") ON DELETE CASCADE,
    "is_active" boolean NOT NULL DEFAULT true,
    "description" text,
    "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Constraint for charge_type
ALTER TABLE "surcharge_policies" DROP CONSTRAINT IF EXISTS "surcharge_policies_charge_type_check";
ALTER TABLE "surcharge_policies" ADD CONSTRAINT "surcharge_policies_charge_type_check"
    CHECK ("charge_type" IN ('FIXED_AMOUNT', 'PERCENT_DAILY_PRICE'));

-- Auto update updated_at trigger
DROP TRIGGER IF EXISTS "update_surcharge_policies_updated_at" ON "surcharge_policies";
CREATE TRIGGER "update_surcharge_policies_updated_at"
    BEFORE UPDATE ON "surcharge_policies"
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Row Level Security
ALTER TABLE "surcharge_policies" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read active surcharge policies" ON "surcharge_policies"
    FOR SELECT USING ("is_active" = true);

