-- Only the current estimate can become a quotation. Every revision keeps its reviewed price snapshot.
CREATE TABLE rev_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  deal_id uuid REFERENCES deals ON DELETE SET NULL,
  currency text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  created_by uuid REFERENCES users ON DELETE SET NULL,
  archived_at timestamptz,
  quote_id uuid UNIQUE REFERENCES rev_quotes,
  CHECK (archived_at IS NULL OR quote_id IS NULL)
);
CREATE UNIQUE INDEX rev_estimate_open ON rev_estimates(deal_id) WHERE archived_at IS NULL AND quote_id IS NULL;
CREATE INDEX rev_estimate_deal ON rev_estimates(deal_id,number DESC);

CREATE TABLE rev_estimate_versions (
  estimate_id uuid NOT NULL REFERENCES rev_estimates,
  revision integer NOT NULL,
  title text NOT NULL,
  introduction text NOT NULL,
  lines jsonb NOT NULL,
  total numeric(14,2) NOT NULL CHECK (total>0),
  valid_until date NOT NULL,
  contact_id bigint,
  company_id bigint,
  saved_by uuid REFERENCES users ON DELETE SET NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(estimate_id,revision)
);
