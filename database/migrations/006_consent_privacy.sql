
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------
-- 1. Resident consent records
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_consents (
    consent_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Pseudonymous internal reference. Do not store resident names,
    -- Social Security numbers, or other direct identifiers here.
    resident_reference VARCHAR(128) NOT NULL,

    status VARCHAR(20) NOT NULL
        CHECK (status IN (
            'ACTIVE',
            'WITHDRAWN',
            'REVOKED',
            'EXPIRED',
            'SUPERSEDED'
        )),

    purposes JSONB NOT NULL,
    data_categories JSONB NOT NULL,
    permitted_actions JSONB NOT NULL,

    effective_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ,

    version INTEGER NOT NULL CHECK (version > 0),

    supersedes_consent_id UUID
        REFERENCES integration_consents(consent_id),

    withdrawal_data JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    created_by VARCHAR(128) NOT NULL,

    CONSTRAINT consent_expiration_after_effective
        CHECK (
            expires_at IS NULL
            OR expires_at > effective_at
        ),

    CONSTRAINT consent_withdrawal_consistency
        CHECK (
            (status = 'WITHDRAWN' AND withdrawal_data IS NOT NULL)
            OR
            (status <> 'WITHDRAWN')
        ),

    CONSTRAINT consent_unique_resident_version
        UNIQUE (resident_reference, version)
);

CREATE INDEX IF NOT EXISTS idx_consents_resident_status
    ON integration_consents(resident_reference, status);

CREATE INDEX IF NOT EXISTS idx_consents_expiration
    ON integration_consents(expires_at)
    WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_consents_supersedes
    ON integration_consents(supersedes_consent_id);

-- ------------------------------------------------------------
-- 2. Authorized recipients
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_consent_recipients (
    consent_id UUID NOT NULL
        REFERENCES integration_consents(consent_id)
        ON DELETE RESTRICT,

    recipient_id VARCHAR(128) NOT NULL,

    recipient_name VARCHAR(200),
    recipient_category VARCHAR(80),

    PRIMARY KEY (consent_id, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_consent_recipients_recipient
    ON integration_consent_recipients(recipient_id);

-- ------------------------------------------------------------
-- 3. Consent evidence
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_consent_evidence (
    evidence_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    consent_id UUID NOT NULL
        REFERENCES integration_consents(consent_id)
        ON DELETE RESTRICT,

    evidence_type VARCHAR(80) NOT NULL,
    evidence_reference VARCHAR(512) NOT NULL,

    captured_at TIMESTAMPTZ NOT NULL,
    captured_by VARCHAR(128) NOT NULL,

    capture_method VARCHAR(80) NOT NULL,

    integrity_hash VARCHAR(128),
    expires_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consent_evidence_consent
    ON integration_consent_evidence(consent_id);

-- ------------------------------------------------------------
-- 4. Consent version history
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_consent_history (
    history_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    consent_id UUID NOT NULL
        REFERENCES integration_consents(consent_id)
        ON DELETE RESTRICT,

    version INTEGER NOT NULL CHECK (version > 0),

    status VARCHAR(20) NOT NULL,
    scope_snapshot JSONB NOT NULL,

    changed_by VARCHAR(128) NOT NULL,
    change_reason VARCHAR(120),

    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (consent_id, version)
);

CREATE INDEX IF NOT EXISTS idx_consent_history_consent
    ON integration_consent_history(consent_id, version DESC);

-- ------------------------------------------------------------
-- 5. Consent audit events
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_consent_audit (
    audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    consent_id UUID
        REFERENCES integration_consents(consent_id)
        ON DELETE RESTRICT,

    consent_version INTEGER,

    action VARCHAR(40) NOT NULL
        CHECK (action IN (
            'CONSENT_CREATED',
            'CONSENT_UPDATED',
            'CONSENT_EVALUATED',
            'CONSENT_WITHDRAWN',
            'CONSENT_REVOKED',
            'CONSENT_EXPIRED',
            'CONSENT_SUPERSEDED'
        )),

    outcome VARCHAR(20) NOT NULL
        CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILED')),

    actor_id VARCHAR(128) NOT NULL,
    actor_type VARCHAR(20) NOT NULL
        CHECK (actor_type IN (
            'RESIDENT',
            'STAFF',
            'SYSTEM',
            'INTEGRATION'
        )),

    correlation_id VARCHAR(128),

    reason_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consent_audit_consent
    ON integration_consent_audit(consent_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_consent_audit_correlation
    ON integration_consent_audit(correlation_id)
    WHERE correlation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_consent_audit_action
    ON integration_consent_audit(action, occurred_at DESC);

-- ------------------------------------------------------------
-- 6. Database safeguards
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_consent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Consent audit records are append-only.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_consent_audit_no_update
    ON integration_consent_audit;

CREATE TRIGGER trg_consent_audit_no_update
    BEFORE UPDATE OR DELETE ON integration_consent_audit
    FOR EACH ROW
    EXECUTE FUNCTION prevent_consent_audit_mutation();

COMMIT;
