CREATE TABLE signing_receipts (
  delivery text PRIMARY KEY,
  owner_ref text NOT NULL,
  envelope_ref text NOT NULL,
  signed_path text NOT NULL,
  completed_at timestamptz NOT NULL,
  payload_sha256 text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signing_receipts_recent ON signing_receipts(owner_ref, received_at DESC);
CREATE TABLE ownvero_rank_exports (
  payment_id uuid PRIMARY KEY REFERENCES rev_payments,
  actor_id uuid NOT NULL REFERENCES users,
  approved_version bigint NOT NULL,
  landing text NOT NULL,
  target text NOT NULL,
  sent_at timestamptz
);
