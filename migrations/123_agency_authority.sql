-- Keep task attribution for the owner. A new contractor grant must not make
-- work from an earlier contract visible again.
ALTER TABLE agency_members ADD COLUMN grant_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE agency_tasks ADD COLUMN assignee_grant uuid;

-- Previous releases had no grant history for completed tasks. Leave those
-- unbound and visible only to people with client-wide read access.
UPDATE agency_tasks t SET assignee_grant=m.grant_id FROM agency_members m
 WHERE m.client_id=t.client_id AND m.user_id=t.assignee AND t.completed_at IS NULL;
-- Repair open assignments stranded by revocation on earlier versions.
UPDATE agency_tasks t SET assignee=c.owner_id FROM agency_clients c
 WHERE c.id=t.client_id AND t.completed_at IS NULL AND t.assignee<>c.owner_id
   AND t.assignee_grant IS NULL;

CREATE FUNCTION agency_bind_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT grant_id INTO NEW.assignee_grant FROM agency_members
    WHERE client_id=NEW.client_id AND user_id=NEW.assignee;
  RETURN NEW;
END $$;
CREATE TRIGGER agency_bind_assignment BEFORE INSERT OR UPDATE OF assignee,client_id ON agency_tasks
  FOR EACH ROW EXECUTE FUNCTION agency_bind_assignment();

-- The original trigger removed a membership but left outstanding assignments
-- and the owner's stale grant form usable after the account was reinstated.
CREATE OR REPLACE FUNCTION agency_expire_grants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  WITH expired AS (
    DELETE FROM agency_members WHERE user_id=NEW.id OR client_id IN
      (SELECT id FROM agency_clients WHERE owner_id=NEW.id) RETURNING client_id,user_id
  ), returned AS (
    UPDATE agency_tasks t SET assignee=c.owner_id,assignee_grant=NULL
      FROM expired e JOIN agency_clients c ON c.id=e.client_id
     WHERE t.client_id=e.client_id AND t.assignee=e.user_id AND t.completed_at IS NULL
  )
  UPDATE agency_clients SET revision=revision+1 WHERE owner_id=NEW.id OR id IN (SELECT client_id FROM expired);
  RETURN NEW;
END $$;

-- A held reservation might already have reached the provider. Mark revocation
-- permanently but only the original live worker can positively cancel it before
-- dispatch. A process crash or missing receipt stays held for manual review.
ALTER TABLE agency_posts ADD COLUMN authority_revoked_at timestamptz;
CREATE OR REPLACE FUNCTION agency_cancel_posts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE agency_posts SET authority_revoked_at=clock_timestamp(),
    status=CASE WHEN status='approved' THEN 'cancelled' ELSE status END
   WHERE status IN ('approved','held') AND authority_revoked_at IS NULL
     AND CASE WHEN TG_TABLE_NAME='users' THEN owner_id=NEW.id ELSE client_id=NEW.id END;
  RETURN NEW;
END $$;
CREATE TRIGGER cancel_reset_posts AFTER UPDATE OF password_hash,access_version ON users
  FOR EACH ROW WHEN (OLD.access_version IS DISTINCT FROM NEW.access_version)
  EXECUTE FUNCTION agency_cancel_posts();
