-- Each install keeps local accounts, tokens and roles. Never store another site's session.
CREATE TABLE workspace_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL,
  origin text NOT NULL,
  UNIQUE(owner_id, origin)
);
CREATE TABLE workspace_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issued_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('analyst','marketer')),
  digest text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  consumed_at timestamptz,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX workspace_pending ON workspace_invitations (email)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;
