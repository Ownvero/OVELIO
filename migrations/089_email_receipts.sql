-- B13–15. Claim before network I/O. A crashed submitter leaves a durable,
-- reviewable reservation, never a retryable failure or an inferred delivery.
ALTER TABLE messages DROP CONSTRAINT messages_status_check;
ALTER TABLE messages ADD CONSTRAINT messages_status_check
  CHECK (status IN ('sent','failed','blocked','not_sent','unconfirmed'));
ALTER TABLE crm_sequence_step_runs DROP CONSTRAINT crm_sequence_step_runs_status_check;
ALTER TABLE crm_sequence_step_runs ADD CONSTRAINT crm_sequence_step_runs_status_check
  CHECK (status IN ('sent','blocked','not_sent','failed','task_created','skipped','unconfirmed'));
CREATE UNIQUE INDEX messages_uncertain ON messages (to_email, md5(source), md5(subject))
  WHERE status = 'unconfirmed' AND mailbox_id IS NULL;

-- The engines retain their content. The SMTP gateway keeps only pseudonymous
-- envelope keys, an opaque delivery identifier and state for reconciliation.
CREATE TABLE engine_email_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  engine text NOT NULL CHECK (engine IN ('listmonk','mautic')),
  recipient_keys text[] NOT NULL,
  campaign_uuid uuid,
  attempt_key text UNIQUE NOT NULL,
  pending_key text NOT NULL,
  status text NOT NULL DEFAULT 'unconfirmed' CHECK (status IN ('sent','failed','unconfirmed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX engine_email_uncertain ON engine_email_attempts (pending_key) WHERE status = 'unconfirmed';
CREATE INDEX engine_email_by_campaign ON engine_email_attempts (campaign_uuid) WHERE campaign_uuid IS NOT NULL;
CREATE INDEX engine_email_recent ON engine_email_attempts (created_at DESC);

-- A receipt targets either an Ownvero CRM message or a gateway attempt for an engine.
-- No raw webhook body, address, or signing secret belongs in this ledger.
CREATE TABLE email_receipts (
  event_id text PRIMARY KEY,
  message_id uuid NOT NULL,
  recipient_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('delivered','bounce','complaint','unsubscribe')),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, recipient_key, kind)
);
CREATE INDEX email_receipts_recent ON email_receipts (received_at DESC);
