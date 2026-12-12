-- A14. The source file stays in the browser. Previews store only a digest of reviewed data.
CREATE TABLE crm_deal_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES users(id),
  file_name text NOT NULL,
  pipeline_name text NOT NULL,
  row_count integer NOT NULL CHECK (row_count BETWEEN 1 AND 250),
  digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz,
  reversed_at timestamptz,
  skipped_rows integer[] NOT NULL DEFAULT '{}',
  CHECK (reversed_at IS NULL OR committed_at IS NOT NULL)
);
CREATE INDEX crm_deal_imports_actor ON crm_deal_imports(actor_id, committed_at DESC);
CREATE INDEX crm_deal_imports_expiry ON crm_deal_imports(created_at) WHERE committed_at IS NULL;

-- A creation has no preimage. Compare the complete postimage before archiving, without
-- keeping a second copy of the contact's details. Preserve links to the original source row.
CREATE TABLE crm_deal_import_rows (
  batch_id uuid NOT NULL REFERENCES crm_deal_imports(id),
  row_number integer NOT NULL CHECK (row_number >= 2),
  deal_id uuid NOT NULL UNIQUE REFERENCES deals(id),
  fingerprint bytea NOT NULL,
  PRIMARY KEY (batch_id, row_number)
);
