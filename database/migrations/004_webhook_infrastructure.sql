
BEGIN;

-- ============================================================
-- 004 WEBHOOK INFRASTRUCTURE
-- BEAST GitHub Integration Engine
--
-- Security principles:
-- - No webhook secrets stored in these tables.
-- - No raw resident payloads stored in delivery logs.
-- - Authorization is represented by evidence references.
-- - Production adapters must enforce access controls.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================
-- 1. INBOUND PROVIDER CONFIGURATION
-- ============================================================

CREATE TABLE IF NOT EXISTS webhook_providers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    integration_id VARCHAR(150) NOT NULL,

    provider_name VARCHAR(150) NOT NULL,

    enabled BOOLEAN NOT NULL DEFAULT FALSE,

    authentication_method VARCHAR(40) NOT NULL,

    signature_algorithm VARCHAR(40),

    signing_key_reference VARCHAR(500),

    authorization_reference VARCHAR(500),

    authorization_verified BOOLEAN NOT NULL DEFAULT FALSE,

    maximum_payload_bytes INTEGER NOT NULL DEFAULT 262144,

    allowed_event_types TEXT[] NOT NULL DEFAULT '{}',

    allowed_content_types TEXT[] NOT NULL
        DEFAULT ARRAY['application/json']::TEXT[],

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT webhook_providers_payload_limit
        CHECK (
            maximum_payload_bytes BETWEEN 1 AND 10485760
        ),

    CONSTRAINT webhook_providers_authentication_method
        CHECK (
            authentication_method IN (
                'HMAC',
                'ED25519',
                'MUTUAL_TLS',
                'PROVIDER_TOKEN'
            )
        ),

    CONSTRAINT webhook_providers_enabled_authorization
        CHECK (
            enabled = FALSE
            OR (
                authorization_verified = TRUE
                AND authorization_reference IS NOT NULL
                AND signing_key_reference IS NOT NULL
            )
        ),

    CONSTRAINT webhook_providers_integration_provider_unique
        UNIQUE (integration_id, provider_name)
);

CREATE INDEX IF NOT EXISTS idx_webhook_providers_enabled
    ON webhook_providers (enabled, integration_id);

-- ============================================================
-- 2. INBOUND WEBHOOK RECEIPTS
-- ============================================================

CREATE TABLE IF NOT EXISTS webhook_inbound_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    provider_id UUID NOT NULL
        REFERENCES webhook_providers(id),

    integration_id VARCHAR(150) NOT NULL,

    provider_event_id VARCHAR(500),

    idempotency_key_hash CHAR(64) NOT NULL,

    payload_hash CHAR(64) NOT NULL,

    event_type VARCHAR(250) NOT NULL,

    content_type VARCHAR(150) NOT NULL,

    payload_size_bytes INTEGER NOT NULL,

    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    signature_verified BOOLEAN NOT NULL DEFAULT FALSE,

    replay_verified BOOLEAN NOT NULL DEFAULT FALSE,

    processing_status VARCHAR(40) NOT NULL DEFAULT 'PENDING',

    failure_code VARCHAR(120),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT webhook_inbound_payload_size
        CHECK (payload_size_bytes >= 0),

    CONSTRAINT webhook_inbound_processing_status
        CHECK (
            processing_status IN (
                'PENDING',
                'PROCESSING',
                'SUCCEEDED',
                'FAILED',
                'DEAD_LETTER'
            )
        ),

    CONSTRAINT webhook_inbound_hash_format
        CHECK (
            idempotency_key_hash ~ '^[a-f0-9]{64}$'
            AND payload_hash ~ '^[a-f0-9]{64}$'
        ),

    CONSTRAINT webhook_inbound_provider_idempotency_unique
        UNIQUE (provider_id, idempotency_key_hash)
);

CREATE INDEX IF NOT EXISTS idx_webhook_inbound_processing
    ON webhook_inbound_receipts (
        processing_status,
        received_at
    );

CREATE INDEX IF NOT EXISTS idx_webhook_inbound_provider_event
    ON webhook_inbound_receipts (
        provider_id,
        provider_event_id
    );

-- ============================================================
-- 3. INBOUND IDEMPOTENCY RECORDS
-- ============================================================

CREATE TABLE IF NOT EXISTS webhook_inbound_idempotency (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    provider_id UUID NOT NULL
        REFERENCES webhook_providers(id),

    idempotency_key_hash CHAR(64) NOT NULL,

    payload_hash CHAR(64) NOT NULL,

    receipt_id UUID
        REFERENCES webhook_inbound_receipts(id),

    state VARCHAR(30) NOT NULL DEFAULT 'RESERVED',

    expires_at TIMESTAMPTZ NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT webhook_idempotency_state
        CHECK (
            state IN (
                'RESERVED',
                'ACCEPTED',
                'COMPLETED',
                'FAILED'
            )
        ),

    CONSTRAINT webhook_idempotency_hash_format
        CHECK (
            idempotency_key_hash ~ '^[a-f0-9]{64}$'
            AND payload_hash ~ '^[a-f0-9]{64}$'
        ),

    CONSTRAINT webhook_idempotency_provider_key_unique
        UNIQUE (provider_id, idempotency_key_hash)
);

CREATE INDEX IF NOT EXISTS idx_webhook_idempotency_expiry
    ON webhook_inbound_idempotency (expires_at);

-- ============================================================
-- 4. INBOUND REPLAY PROTECTION
-- ============================================================

CREATE TABLE IF NOT EXISTS webhook_inbound_replays (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    provider_id UUID NOT NULL
        REFERENCES webhook_providers(id),

    provider_event_id VARCHAR(500) NOT NULL,

    payload_hash CHAR(64) NOT NULL,

    signed_timestamp TIMESTAMPTZ NOT NULL,

    expires_at TIMESTAMPTZ NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT webhook_replay_hash_format
        CHECK (payload_hash ~ '^[a-f0-9]{64}$'),

    CONSTRAINT webhook_replay_provider_event_unique
        UNIQUE (provider_id, provider_event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_replay_expiry
    ON webhook_inbound_replays (expires_at);

-- ============================================================
-- 5. OUTBOUND SUBSCRIPTIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS webhook_outbound_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    integration_id VARCHAR(150) NOT NULL,

    name VARCHAR(200) NOT NULL,

    destination_url TEXT NOT NULL,

    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',

    event_types TEXT[] NOT NULL DEFAULT '{}',

    authorization_reference VARCHAR(500),

    authorization_verified BOOLEAN NOT NULL DEFAULT FALSE,

    signing_key_reference VARCHAR(500),

    signature_algorithm VARCHAR(40) NOT NULL DEFAULT 'HMAC_SHA256',

    allowed_classifications TEXT[] NOT NULL
        DEFAULT ARRAY['PUBLIC']::TEXT[],

    timeout_ms INTEGER NOT NULL DEFAULT 10000,

    max_attempts INTEGER NOT NULL DEFAULT 5,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT webhook_outbound_status
        CHECK (
            status IN (
                'PENDING',
                'ACTIVE',
                'PAUSED',
                'REVOKED'
            )
        ),

    CONSTRAINT webhook_outbound_https
        CHECK (destination_url ~ '^https://'),

    CONSTRAINT webhook_outbound_signature_algorithm
        CHECK (
            signature_algorithm IN (
                'HMAC_SHA256',
                'HMAC_SHA512',
                'ED25519'
            )
        ),

    CONSTRAINT webhook_outbound_timeout
        CHECK (timeout_ms BETWEEN 1 AND 30000),

    CONSTRAINT webhook_outbound_attempt_limit
        CHECK (max_attempts BETWEEN 1 AND 10),

    CONSTRAINT webhook_outbound_classifications
        CHECK (
            allowed_classifications <@
            ARRAY[
                'PUBLIC',
                'INTERNAL',
                'CONFIDENTIAL',
                'RESTRICTED'
            ]::TEXT[]
        ),

    CONSTRAINT webhook_outbound_active_authorization
        CHECK (
            status <> 'ACTIVE'
            OR (
                authorization_verified = TRUE
                AND authorization_reference IS NOT NULL
                AND signing_key_reference IS NOT NULL
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_webhook_outbound_subscription_status
    ON webhook_outbound_subscriptions (
        status,
        integration_id
    );

CREATE INDEX IF NOT EXISTS idx_webhook_outbound_event_types
    ON webhook_outbound_subscriptions
    USING GIN (event_types);

-- ============================================================
-- 6. OUTBOUND DELIVERY RECORDS
-- ============================================================

CREATE TABLE IF NOT EXISTS webhook_outbound_deliveries (
    id UUID PRIMARY KEY,

    event_id VARCHAR(500) NOT NULL,

    subscription_id UUID NOT NULL
        REFERENCES webhook_outbound_subscriptions(id),

    integration_id VARCHAR(150) NOT NULL,

    status VARCHAR(40) NOT NULL DEFAULT 'QUEUED',

    attempt INTEGER NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    next_attempt_at TIMESTAMPTZ,

    http_status INTEGER,

    response_excerpt VARCHAR(500),

    failure_code VARCHAR(120),

    transport_accepted BOOLEAN DEFAULT FALSE,

    CONSTRAINT webhook_outbound_delivery_status
        CHECK (
            status IN (
                'QUEUED',
                'SENDING',
                'DELIVERED',
                'RETRY_SCHEDULED',
                'FAILED',
                'BLOCKED',
                'CANCELLED'
            )
        ),

    CONSTRAINT webhook_outbound_delivery_attempt
        CHECK (attempt BETWEEN 0 AND 10),

    CONSTRAINT webhook_outbound_http_status
        CHECK (
            http_status IS NULL
            OR http_status BETWEEN 100 AND 599
        ),

    CONSTRAINT webhook_outbound_delivery_unique
        UNIQUE (event_id, subscription_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_outbound_due_retries
    ON webhook_outbound_deliveries (
        next_attempt_at,
        id
    )
    WHERE status = 'RETRY_SCHEDULED';

CREATE INDEX IF NOT EXISTS idx_webhook_outbound_delivery_status
    ON webhook_outbound_deliveries (
        status,
        updated_at
    );

CREATE INDEX IF NOT EXISTS idx_webhook_outbound_delivery_event
    ON webhook_outbound_deliveries (event_id);

-- ============================================================
-- 7. WEBHOOK OPERATIONAL AUDIT
-- ============================================================

CREATE TABLE IF NOT EXISTS webhook_operational_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    integration_id VARCHAR(150) NOT NULL,

    resource_type VARCHAR(100) NOT NULL,

    resource_id VARCHAR(500) NOT NULL,

    action VARCHAR(120) NOT NULL,

    actor_reference VARCHAR(250),

    outcome VARCHAR(40) NOT NULL,

    reason_code VARCHAR(120),

    correlation_id VARCHAR(250),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT webhook_audit_outcome
        CHECK (
            outcome IN (
                'SUCCESS',
                'DENIED',
                'FAILED',
                'PENDING'
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_webhook_audit_resource
    ON webhook_operational_audit (
        resource_type,
        resource_id,
        created_at DESC
    );

CREATE INDEX IF NOT EXISTS idx_webhook_audit_integration
    ON webhook_operational_audit (
        integration_id,
        created_at DESC
    );

COMMIT;
