
-- ============================================================
-- BEAST GitHub Integration Engine
-- Migration: 007_audit_compliance.sql
-- Phase 9: Audit and Compliance
--
-- IMPORTANT:
-- Review and execute through an authorized database migration
-- process. This migration does not itself establish legal
-- compliance or authorize retention/deletion decisions.
-- ============================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------
-- 1. Audit events
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_audit_events (
    audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    schema_version INTEGER NOT NULL DEFAULT 1,

    category VARCHAR(100) NOT NULL,
    action VARCHAR(150) NOT NULL,

    outcome VARCHAR(50) NOT NULL,
    severity VARCHAR(50) NOT NULL,

    actor JSONB NOT NULL,
    resource JSONB NOT NULL,
    request_context JSONB NOT NULL DEFAULT '{}'::jsonb,
    data_classification JSONB NOT NULL,

    reason_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

    occurred_at TIMESTAMPTZ NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT audit_schema_version_positive
        CHECK (schema_version > 0),

    CONSTRAINT audit_category_not_empty
        CHECK (length(trim(category)) > 0),

    CONSTRAINT audit_action_not_empty
        CHECK (length(trim(action)) > 0),

    CONSTRAINT audit_actor_object
        CHECK (jsonb_typeof(actor) = 'object'),

    CONSTRAINT audit_resource_object
        CHECK (jsonb_typeof(resource) = 'object'),

    CONSTRAINT audit_context_object
        CHECK (jsonb_typeof(request_context) = 'object'),

    CONSTRAINT audit_classification_object
        CHECK (jsonb_typeof(data_classification) = 'object'),

    CONSTRAINT audit_reason_codes_array
        CHECK (jsonb_typeof(reason_codes) = 'array'),

    CONSTRAINT audit_metadata_object
        CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_audit_events_occurred
    ON integration_audit_events (
        occurred_at DESC,
        audit_id DESC
    );

CREATE INDEX IF NOT EXISTS idx_audit_events_category
    ON integration_audit_events (
        category,
        occurred_at DESC
    );

CREATE INDEX IF NOT EXISTS idx_audit_events_action
    ON integration_audit_events (
        action,
        occurred_at DESC
    );

CREATE INDEX IF NOT EXISTS idx_audit_events_outcome
    ON integration_audit_events (
        outcome,
        occurred_at DESC
    );

CREATE INDEX IF NOT EXISTS idx_audit_events_severity
    ON integration_audit_events (
        severity,
        occurred_at DESC
    );

CREATE INDEX IF NOT EXISTS idx_audit_events_actor
    ON integration_audit_events
    USING GIN (actor);

CREATE INDEX IF NOT EXISTS idx_audit_events_resource
    ON integration_audit_events
    USING GIN (resource);

-- ------------------------------------------------------------
-- 2. Integrity chain
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_audit_integrity (
    sequence BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    audit_id UUID NOT NULL UNIQUE
        REFERENCES integration_audit_events(audit_id)
        ON DELETE RESTRICT,

    previous_hash CHAR(64) NOT NULL,
    event_hash CHAR(64) NOT NULL,

    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT audit_integrity_sequence_positive
        CHECK (sequence > 0),

    CONSTRAINT audit_integrity_previous_hash_format
        CHECK (previous_hash ~ '^[a-f0-9]{64}$'),

    CONSTRAINT audit_integrity_event_hash_format
        CHECK (event_hash ~ '^[a-f0-9]{64}$')
);

CREATE INDEX IF NOT EXISTS idx_audit_integrity_audit_id
    ON integration_audit_integrity(audit_id);

-- ------------------------------------------------------------
-- 3. Integrity checkpoints
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_audit_checkpoints (
    checkpoint_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    sequence BIGINT NOT NULL,
    last_audit_id UUID NOT NULL,

    chain_hash CHAR(64) NOT NULL,
    algorithm VARCHAR(20) NOT NULL DEFAULT 'SHA-256',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT audit_checkpoint_sequence_positive
        CHECK (sequence > 0),

    CONSTRAINT audit_checkpoint_hash_format
        CHECK (chain_hash ~ '^[a-f0-9]{64}$'),

    CONSTRAINT audit_checkpoint_algorithm
        CHECK (algorithm = 'SHA-256'),

    CONSTRAINT audit_checkpoint_sequence_unique
        UNIQUE (sequence),

    CONSTRAINT audit_checkpoint_integrity_reference
        FOREIGN KEY (sequence)
        REFERENCES integration_audit_integrity(sequence)
        ON DELETE RESTRICT
);

-- ------------------------------------------------------------
-- 4. Retention policies
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_audit_retention_policies (
    policy_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,

    applicable_categories JSONB NOT NULL,

    retention_days INTEGER NOT NULL,
    action_after_retention VARCHAR(20) NOT NULL,

    requires_approval BOOLEAN NOT NULL DEFAULT TRUE,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,

    effective_at TIMESTAMPTZ NOT NULL,

    reviewed_at TIMESTAMPTZ,
    reviewed_by VARCHAR(150),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT audit_policy_name_not_empty
        CHECK (length(trim(name)) > 0),

    CONSTRAINT audit_policy_categories_array
        CHECK (
            jsonb_typeof(applicable_categories) = 'array'
        ),

    CONSTRAINT audit_policy_retention_positive
        CHECK (retention_days > 0),

    CONSTRAINT audit_policy_action
        CHECK (
            action_after_retention IN (
                'RETAIN',
                'ARCHIVE',
                'DELETE'
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_audit_retention_policy_enabled
    ON integration_audit_retention_policies(enabled);

-- ------------------------------------------------------------
-- 5. Legal holds
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_audit_legal_holds (
    hold_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    resource_type VARCHAR(30) NOT NULL,
    resource_id UUID,
    category VARCHAR(100),

    reason TEXT NOT NULL,
    authority_reference VARCHAR(500) NOT NULL,

    placed_by VARCHAR(150) NOT NULL,
    placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    expires_at TIMESTAMPTZ,

    released_at TIMESTAMPTZ,
    released_by VARCHAR(150),
    release_reason TEXT,

    active BOOLEAN NOT NULL DEFAULT TRUE,

    CONSTRAINT audit_hold_resource_type
        CHECK (
            resource_type IN (
                'AUDIT_EVENT',
                'AUDIT_CATEGORY',
                'ALL_AUDIT'
            )
        ),

    CONSTRAINT audit_hold_reason_not_empty
        CHECK (length(trim(reason)) > 0),

    CONSTRAINT audit_hold_authority_not_empty
        CHECK (length(trim(authority_reference)) > 0),

    CONSTRAINT audit_hold_actor_not_empty
        CHECK (length(trim(placed_by)) > 0),

    CONSTRAINT audit_hold_resource_requirements
        CHECK (
            (
                resource_type = 'AUDIT_EVENT'
                AND resource_id IS NOT NULL
                AND category IS NULL
            )
            OR
            (
                resource_type = 'AUDIT_CATEGORY'
                AND resource_id IS NULL
                AND category IS NOT NULL
            )
            OR
            (
                resource_type = 'ALL_AUDIT'
                AND resource_id IS NULL
                AND category IS NULL
            )
        ),

    CONSTRAINT audit_hold_release_consistency
        CHECK (
            (
                active = TRUE
                AND released_at IS NULL
                AND released_by IS NULL
            )
            OR
            (
                active = FALSE
                AND released_at IS NOT NULL
                AND released_by IS NOT NULL
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_audit_holds_active
    ON integration_audit_legal_holds(active, expires_at);

CREATE INDEX IF NOT EXISTS idx_audit_holds_resource
    ON integration_audit_legal_holds(resource_type, resource_id);

CREATE INDEX IF NOT EXISTS idx_audit_holds_category
    ON integration_audit_legal_holds(category);

-- ------------------------------------------------------------
-- 6. Retention execution records
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_audit_retention_records (
    retention_record_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    audit_id UUID NOT NULL
        REFERENCES integration_audit_events(audit_id)
        ON DELETE RESTRICT,

    policy_id UUID NOT NULL
        REFERENCES integration_audit_retention_policies(policy_id)
        ON DELETE RESTRICT,

    status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',

    eligible_at TIMESTAMPTZ NOT NULL,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    action VARCHAR(20) NOT NULL,

    legal_hold_applied BOOLEAN NOT NULL DEFAULT FALSE,
    approval_required BOOLEAN NOT NULL DEFAULT TRUE,

    approved_by VARCHAR(150),
    approved_at TIMESTAMPTZ,

    completed_at TIMESTAMPTZ,
    completion_reference VARCHAR(500),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT audit_retention_record_status
        CHECK (
            status IN (
                'ACTIVE',
                'ARCHIVED',
                'PENDING_DELETION',
                'DELETED',
                'LEGAL_HOLD'
            )
        ),

    CONSTRAINT audit_retention_record_action
        CHECK (
            action IN (
                'RETAIN',
                'ARCHIVE',
                'DELETE'
            )
        ),

    CONSTRAINT audit_retention_approval_consistency
        CHECK (
            (approved_by IS NULL AND approved_at IS NULL)
            OR
            (approved_by IS NOT NULL AND approved_at IS NOT NULL)
        ),

    CONSTRAINT audit_retention_completion_consistency
        CHECK (
            (completed_at IS NULL AND completion_reference IS NULL)
            OR
            (completed_at IS NOT NULL AND completion_reference IS NOT NULL)
        ),

    CONSTRAINT audit_retention_audit_policy_unique
        UNIQUE (audit_id, policy_id)
);

CREATE INDEX IF NOT EXISTS idx_audit_retention_eligible
    ON integration_audit_retention_records(
        status,
        eligible_at
    );

-- ------------------------------------------------------------
-- 7. Retention event history
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_audit_retention_history (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    audit_id UUID,
    hold_id UUID,
    policy_id UUID,

    action VARCHAR(50) NOT NULL,
    actor_id VARCHAR(150) NOT NULL,

    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reason TEXT NOT NULL,

    CONSTRAINT audit_retention_history_action
        CHECK (
            action IN (
                'POLICY_EVALUATED',
                'LEGAL_HOLD_PLACED',
                'LEGAL_HOLD_RELEASED',
                'ARCHIVE_APPROVED',
                'DELETION_APPROVED',
                'RETENTION_COMPLETED'
            )
        ),

    CONSTRAINT audit_retention_history_reason
        CHECK (length(trim(reason)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_audit_retention_history_audit
    ON integration_audit_retention_history(
        audit_id,
        occurred_at DESC
    );

CREATE INDEX IF NOT EXISTS idx_audit_retention_history_hold
    ON integration_audit_retention_history(
        hold_id,
        occurred_at DESC
    );

-- ------------------------------------------------------------
-- 8. Append-only protection for audit events
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_audit_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION
        'Audit events are append-only. Mutation is prohibited.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_event_no_update
    ON integration_audit_events;

CREATE TRIGGER trg_audit_event_no_update
BEFORE UPDATE OR DELETE
ON integration_audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_event_mutation();

-- ------------------------------------------------------------
-- 9. Append-only protection for integrity records
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_audit_integrity_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION
        'Audit integrity records are append-only.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_integrity_no_update
    ON integration_audit_integrity;

CREATE TRIGGER trg_audit_integrity_no_update
BEFORE UPDATE OR DELETE
ON integration_audit_integrity
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_integrity_mutation();

-- ------------------------------------------------------------
-- 10. Append-only protection for retention history
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_retention_history_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION
        'Retention history is append-only.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_retention_history_no_update
    ON integration_audit_retention_history;

CREATE TRIGGER trg_retention_history_no_update
BEFORE UPDATE OR DELETE
ON integration_audit_retention_history
FOR EACH ROW
EXECUTE FUNCTION prevent_retention_history_mutation();

-- ------------------------------------------------------------
-- 11. Database access guidance
-- ------------------------------------------------------------

COMMENT ON TABLE integration_audit_events IS
    'Append-only audit events. Application roles should receive INSERT and SELECT only.';

COMMENT ON TABLE integration_audit_integrity IS
    'SHA-256 integrity-chain records linked to audit events.';

COMMENT ON TABLE integration_audit_checkpoints IS
    'Integrity checkpoints. Export or sign checkpoints independently for stronger protection.';

COMMENT ON TABLE integration_audit_legal_holds IS
    'Legal holds preventing unauthorized archival or deletion of audit evidence.';

COMMENT ON TABLE integration_audit_retention_records IS
    'Controlled retention lifecycle state for audit events.';

COMMENT ON TABLE integration_audit_retention_history IS
    'Append-only history of retention and legal-hold operations.';

COMMIT;
