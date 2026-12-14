-- Restoration of an operator's role must not silently restore their external grants.
CREATE FUNCTION retire_provider_approvals() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.disabled_at IS NOT NULL OR NEW.role <> 'admin' THEN
    UPDATE inbox_connections SET credentials=NULL,revision=gen_random_uuid()
      WHERE owner_id=OLD.id AND credentials IS NOT NULL;
  END IF;
  IF NEW.disabled_at IS NOT NULL OR NEW.role='analyst' THEN
    WITH stopped AS (
      UPDATE newsletter_holdbacks h SET state='stopped',held='{}',variants='{}',
        note='Approver access revoked. Review the sample separately.',updated_at=now()
      FROM newsletter_drafts n WHERE n.id=h.draft_id AND n.approved_by=OLD.id
        AND h.state IN ('sampling','waiting') RETURNING h.draft_id
    )
    UPDATE newsletter_drafts SET status='cancelled',updated_at=now(),version=version+1
      WHERE id IN (SELECT draft_id FROM stopped) AND status IN ('sending','scheduled');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_retire_approvals AFTER UPDATE OF role, disabled_at ON users
  FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role OR OLD.disabled_at IS DISTINCT FROM NEW.disabled_at)
  EXECUTE FUNCTION retire_provider_approvals();
