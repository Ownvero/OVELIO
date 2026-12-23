-- F18. Company research is private to its curator. A unique, canonical domain
-- also prevents bypassing a suppression by re-entering it under another account.
CREATE TABLE crm_prospects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id),
  name text NOT NULL,
  domain text NOT NULL UNIQUE,
  industry text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'unconfirmed', 'imported', 'suppressed')),
  company_id bigint,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'imported') = (company_id IS NOT NULL))
);
CREATE INDEX crm_prospects_owner ON crm_prospects (owner_id, updated_at DESC, id);

CREATE TABLE crm_prospect_evidence (
  prospect_id uuid NOT NULL REFERENCES crm_prospects(id),
  version integer NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  source text NOT NULL CHECK (source IN ('supplied', 'licensed', 'register', 'ownvero_leads')),
  reference text NOT NULL,
  rights text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (prospect_id, version)
);
