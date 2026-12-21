
-- ============================================================
-- BEAST GitHub Integration Engine
-- Migration: 005_event_processing.sql
-- Phase 7: Event Processing and Queues
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Main integration event records
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_events (
    event_id UUID PRIMARY KEY,
    idempotency_key VARCHAR(255) NOT NULL UNIQUE,
    event_type VARCHAR(150) NOT NULL,
    event_version VARCHAR(20) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0,
    envelope JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT integration_events_status_check
      CHECK (
        status IN (
          'PENDING',
          'PROCESSING',
          'PROCESSED',
          'FAILED',
          'DEAD_LETTERED'
        )
      ),

    CONSTRAINT integration_events_attempts_check
      CHECK (attempts >= 0),

    CONSTRAINT integration_events_type_check
      CHECK (
        event_type ~ '^[A-Z0-9_.-]{1,150}$'
      )
);

CREATE INDEX IF NOT EXISTS idx_integration_events_status
    ON integration_events(status);

CREATE INDEX IF NOT EXISTS idx_integration_events_created
    ON integration_events(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_integration_events_type_version
    ON integration_events(event_type, event_version);

CREATE INDEX IF NOT EXISTS idx_integration_events_envelope
    ON integration_events USING GIN(envelope);

-- ------------------------------------------------------------
-- 2. Transactional outbox
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_event_outbox (
    outbox_id UUID PRIMARY KEY,
    event_id UUID NOT NULL
      REFERENCES integration_events(event_id)
      ON DELETE RESTRICT,

    destination VARCHAR(100) NOT NULL DEFAULT 'DEFAULT_QUEUE',
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0,
    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    claimed_at TIMESTAMPTZ,
    claimed_by VARCHAR(150),
    last_error_code VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT integration_event_outbox_status_check
      CHECK (
        status IN (
          'PENDING',
          'CLAIMED',
          'PUBLISHED',
          'FAILED'
        )
      ),

    CONSTRAINT integration_event_outbox_attempts_check
      CHECK (attempts >= 0),

    CONSTRAINT integration_event_outbox_event_destination_unique
      UNIQUE(event_id, destination)
);

CREATE INDEX IF NOT EXISTS idx_event_outbox_dispatch
    ON integration_event_outbox(status, available_at);

CREATE INDEX IF NOT EXISTS idx_event_outbox_claimed
    ON integration_event_outbox(claimed_at)
    WHERE status = 'CLAIMED';

-- ------------------------------------------------------------
-- 3. Dead-letter records
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_event_dead_letters (
    dead_letter_id UUID PRIMARY KEY,
    event_id UUID NOT NULL
      REFERENCES integration_events(event_id)
      ON DELETE RESTRICT,

    event_type VARCHAR(150) NOT NULL,
    event_version VARCHAR(20) NOT NULL,
    payload JSONB NOT NULL,
    failure_code VARCHAR(100) NOT NULL,
    failure_summary VARCHAR(500) NOT NULL,
    attempts INTEGER NOT NULL,
    failed_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN',

    CONSTRAINT integration_event_dead_letter_status_check
      CHECK (
        status IN (
          'OPEN',
          'RESOLVED',
          'REPLAYED',
          'EXPIRED'
        )
      ),

    CONSTRAINT integration_event_dead_letter_attempts_check
      CHECK (attempts >= 1),

    CONSTRAINT integration_event_dead_letter_expiry_check
      CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_event_dead_letters_status
    ON integration_event_dead_letters(status, expires_at);

CREATE INDEX IF NOT EXISTS idx_event_dead_letters_event
    ON integration_event_dead_letters(event_id);

-- ------------------------------------------------------------
-- 4. Processing leases
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_event_processing_leases (
    event_id UUID PRIMARY KEY
      REFERENCES integration_events(event_id)
      ON DELETE CASCADE,

    worker_id VARCHAR(150) NOT NULL,
    lease_expires_at TIMESTAMPTZ NOT NULL,
    attempt INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT integration_event_lease_attempt_check
      CHECK (attempt >= 1)
);

CREATE INDEX IF NOT EXISTS idx_event_processing_lease_expiry
    ON integration_event_processing_leases(lease_expires_at);

-- ------------------------------------------------------------
-- 5. Event processing history
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_event_processing_history (
    history_id UUID PRIMARY KEY,
    event_id UUID NOT NULL
      REFERENCES integration_events(event_id)
      ON DELETE RESTRICT,

    worker_id VARCHAR(150) NOT NULL,
    attempt INTEGER NOT NULL,
    outcome VARCHAR(30) NOT NULL,
    error_code VARCHAR(100),
    started_at TIMESTAMPTZ NOT NULL,
    completed_at TIMESTAMPTZ,

    CONSTRAINT integration_event_history_attempt_check
      CHECK (attempt >= 1),

    CONSTRAINT integration_event_history_outcome_check
      CHECK (
        outcome IN (
          'STARTED',
          'PROCESSED',
          'FAILED',
          'TIMED_OUT',
          'DEAD_LETTERED'
        )
      )
);

CREATE INDEX IF NOT EXISTS idx_event_history_event
    ON integration_event_processing_history(event_id, started_at DESC);

-- ------------------------------------------------------------
-- 6. Operational event audit
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS integration_event_audit (
    audit_id UUID PRIMARY KEY,
    event_id UUID,
    action VARCHAR(100) NOT NULL,
    actor_id VARCHAR(150) NOT NULL,
    reason VARCHAR(500),
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_event_audit_event
    ON integration_event_audit(event_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_audit_action
    ON integration_event_audit(action, occurred_at DESC);

COMMIT;
