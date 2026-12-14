-- Destination-only receipts. The exported document contains no local identifiers.
CREATE TABLE workspace_snapshot_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id),
  digest text NOT NULL,
  selection text[] NOT NULL,
  manifest jsonb NOT NULL DEFAULT '[]',
  previous_layout jsonb,
  applied_at timestamptz NOT NULL DEFAULT now(),
  rolled_back_at timestamptz
);
CREATE UNIQUE INDEX workspace_snapshot_active ON workspace_snapshot_runs(owner_id,digest) WHERE rolled_back_at IS NULL;
CREATE INDEX workspace_snapshot_history ON workspace_snapshot_runs(owner_id,applied_at DESC);
