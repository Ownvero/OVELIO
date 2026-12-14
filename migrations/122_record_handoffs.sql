-- Reject an in-flight response across a change of ownership, even if a grant
-- was revoked and restored. No writes on normal unassigned event ingestion.
CREATE TABLE record_access_epoch (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision bigint NOT NULL DEFAULT 0
);
INSERT INTO record_access_epoch DEFAULT VALUES;
CREATE FUNCTION bump_record_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.record_access_epoch SET revision=revision+1;
  RETURN NULL;
END
$$;
CREATE TRIGGER owner_epoch AFTER INSERT OR UPDATE OR DELETE ON record_owners
 FOR EACH STATEMENT EXECUTE FUNCTION bump_record_epoch();
CREATE TRIGGER deal_party_epoch AFTER UPDATE OF owner_id,contact_id,company_id ON deals
 FOR EACH STATEMENT EXECUTE FUNCTION bump_record_epoch();
CREATE TRIGGER secondary_contact_epoch AFTER INSERT OR DELETE OR UPDATE ON deal_contacts
 FOR EACH STATEMENT EXECUTE FUNCTION bump_record_epoch();
CREATE TRIGGER assigned_task_epoch AFTER UPDATE OF assignee_id,deal_id,contact_id,company_id ON tasks
 FOR EACH STATEMENT EXECUTE FUNCTION bump_record_epoch();
