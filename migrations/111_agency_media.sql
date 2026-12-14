CREATE TABLE agency_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES agency_clients,
  owner_id uuid NOT NULL REFERENCES users,
  request_id uuid NOT NULL,
  body text NOT NULL,
  page_id text,
  publish_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','cancelled','held','published')),
  approved_at timestamptz,
  reserved_at timestamptz,
  receipt text UNIQUE,
  UNIQUE (owner_id, request_id)
);
CREATE INDEX agency_posts_calendar ON agency_posts(client_id,publish_at);
CREATE TABLE agency_ad_reports (
  client_id uuid PRIMARY KEY REFERENCES agency_clients,
  report jsonb NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
-- Re-enabling an old link or administrator must not re-enable publication.
CREATE FUNCTION agency_cancel_posts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    UPDATE agency_posts SET status='cancelled' WHERE owner_id=NEW.id AND status='approved';
  ELSE
    UPDATE agency_posts SET status='cancelled' WHERE client_id=NEW.id AND status='approved';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER cancel_owner_posts AFTER UPDATE OF disabled_at,role ON users FOR EACH ROW
  WHEN (OLD.disabled_at IS DISTINCT FROM NEW.disabled_at OR OLD.role IS DISTINCT FROM NEW.role)
  EXECUTE FUNCTION agency_cancel_posts();
CREATE TRIGGER cancel_client_posts AFTER UPDATE OF stage,owner_id ON agency_clients FOR EACH ROW
  WHEN (NEW.stage <> 'Active' OR OLD.owner_id IS DISTINCT FROM NEW.owner_id)
  EXECUTE FUNCTION agency_cancel_posts();
