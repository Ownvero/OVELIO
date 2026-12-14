-- A disabled or demoted publisher must republish, and a former sender must enrol
-- again. Do not rewrite the author, content or run history on revocation.
ALTER TABLE users ADD COLUMN access_version bigint NOT NULL DEFAULT 0;
ALTER TABLE journey_flow_versions ADD COLUMN authority_revoked_at timestamptz;
ALTER TABLE crm_sequence_enrolments ADD COLUMN authority_revoked_at timestamptz;
CREATE INDEX journey_authority ON journey_flow_versions (published_by) WHERE authority_revoked_at IS NULL;
CREATE INDEX sequence_authority ON crm_sequence_enrolments (sender_id) WHERE status = 'active';

UPDATE journey_flow_versions v SET authority_revoked_at = now()
 WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = v.published_by AND u.disabled_at IS NULL AND u.role IN ('admin','marketer'));
UPDATE crm_sequence_enrolments e SET authority_revoked_at = now()
 WHERE e.status = 'active' AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = e.sender_id AND u.disabled_at IS NULL AND u.role IN ('admin','marketer'));

-- Include maintenance SQL and credential resets. A sign-in which started before
-- the change must not install a new session using its earlier verification.
CREATE FUNCTION invalidate_user_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.access_version := OLD.access_version + 1;
  DELETE FROM sessions WHERE user_id = OLD.id;
  IF NEW.disabled_at IS NOT NULL OR (OLD.role = 'admin' AND NEW.role <> 'admin') THEN
    UPDATE workspace_invitations SET revoked_at = now()
      WHERE issued_by = OLD.id AND consumed_at IS NULL AND revoked_at IS NULL;
  END IF;
  IF NEW.disabled_at IS NOT NULL OR NEW.role = 'analyst' OR (OLD.role = 'admin' AND NEW.role <> 'admin') THEN
    UPDATE journey_flow_versions SET authority_revoked_at = now()
      WHERE published_by = OLD.id AND authority_revoked_at IS NULL;
    UPDATE crm_sequence_enrolments SET authority_revoked_at = now()
      WHERE sender_id = OLD.id AND status = 'active' AND authority_revoked_at IS NULL;
  END IF;
  IF NEW.disabled_at IS NOT NULL OR NEW.role = 'analyst' THEN
    DELETE FROM crm_mailbox_members WHERE user_id = OLD.id OR mailbox_id IN (SELECT id FROM crm_mailboxes WHERE user_id = OLD.id);
    DELETE FROM crm_mailbox_oauth_states WHERE user_id = OLD.id;
    DELETE FROM crm_mailbox_routing WHERE assignee_id = OLD.id OR mailbox_id IN (SELECT id FROM crm_mailboxes WHERE user_id = OLD.id);
    UPDATE crm_mailbox_thread_team SET assignee_id = NULL, updated_at = now()
      WHERE assignee_id = OLD.id OR mailbox_id IN (SELECT id FROM crm_mailboxes WHERE user_id = OLD.id);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_invalidate_access BEFORE UPDATE OF role, disabled_at, password_hash ON users
  FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role OR OLD.disabled_at IS DISTINCT FROM NEW.disabled_at
    OR OLD.password_hash IS DISTINCT FROM NEW.password_hash)
  EXECUTE FUNCTION invalidate_user_access();
