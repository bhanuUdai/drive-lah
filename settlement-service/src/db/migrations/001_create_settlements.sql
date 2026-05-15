-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Settlement status enum
DO $$ BEGIN
    CREATE TYPE settlement_status AS ENUM ('pending', 'completed', 'failed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Settlements table
CREATE TABLE IF NOT EXISTS settlements (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    booking_id              VARCHAR(255) NOT NULL,
    user_id                 VARCHAR(255) NOT NULL,
    
    -- Charge breakdown
    base_fare_cents         INTEGER NOT NULL CHECK (base_fare_cents >= 0),
    overage_charge_cents    INTEGER NOT NULL CHECK (overage_charge_cents >= 0),
    late_fee_cents          INTEGER NOT NULL CHECK (late_fee_cents >= 0),
    total_amount_cents      INTEGER NOT NULL CHECK (total_amount_cents >= 0),
    
    -- Payment details
    pre_auth_id             VARCHAR(255) NOT NULL,
    pre_auth_amount_cents   INTEGER NOT NULL CHECK (pre_auth_amount_cents >= 0),
    captured_amount_cents   INTEGER CHECK (captured_amount_cents >= 0),
    
    -- Idempotency & status
    idempotency_key         VARCHAR(255) NOT NULL,
    status                  settlement_status NOT NULL DEFAULT 'pending',
    
    -- Audit data
    gateway_response        JSONB,
    raw_event               JSONB NOT NULL,
    
    -- Timestamps
    created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    
    -- Constraints
    CONSTRAINT uq_booking_id UNIQUE (booking_id)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_settlements_user_id ON settlements(user_id);
CREATE INDEX IF NOT EXISTS idx_settlements_status ON settlements(status);
CREATE INDEX IF NOT EXISTS idx_settlements_created_at ON settlements(created_at);

-- Updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Create trigger only if it doesn't exist
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'update_settlements_updated_at'
    ) THEN
        CREATE TRIGGER update_settlements_updated_at
            BEFORE UPDATE ON settlements
            FOR EACH ROW
            EXECUTE FUNCTION update_updated_at_column();
    END IF;
END $$;
