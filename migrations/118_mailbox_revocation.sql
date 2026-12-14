-- C11. Limit permission checks to distinct accounts. A re-issued grant is
-- a new authorisation even if the owner and member IDs did not change.
ALTER TABLE crm_mailbox_members ADD COLUMN grant_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE crm_mailboxes ADD COLUMN connection_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE INDEX activities_inbox ON activities (mailbox_id,contact_id,occurred_at DESC,id DESC)
  WHERE type='email' AND contact_id IS NOT NULL;
CREATE INDEX activities_linked_message ON activities (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX messages_inbox ON messages (mailbox_id,contact_id,created_at DESC,id DESC)
  WHERE category='sales' AND contact_id IS NOT NULL;

-- Retire bearer credentials with the operator. A role restore alone must not
-- restore access. Reconnect via a fresh OAuth flow after reauthorisation.
CREATE FUNCTION retire_mailbox_credentials() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.disabled_at IS NOT NULL OR NEW.role='analyst' THEN
    UPDATE crm_mailboxes SET status='revoked',refresh_token_enc='',access_token_enc=NULL,access_expires_at=NULL,
      connection_id=gen_random_uuid(),updated_at=now(),last_error='Owner access revoked. Reconnect this account.'
      WHERE user_id=OLD.id;
  END IF;
  IF NEW.disabled_at IS NOT NULL OR NEW.role<>'admin' THEN
    UPDATE channel_providers SET secrets_enc='' WHERE updated_by=OLD.id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_retire_mailbox_credentials AFTER UPDATE OF role,disabled_at ON users
  FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role OR OLD.disabled_at IS DISTINCT FROM NEW.disabled_at)
  EXECUTE FUNCTION retire_mailbox_credentials();

UPDATE crm_mailboxes SET status='revoked',refresh_token_enc='',access_token_enc=NULL,access_expires_at=NULL,
  connection_id=gen_random_uuid(),updated_at=now(),last_error='Access revoked. Reconnect this account.'
  WHERE status='revoked' OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id=user_id AND disabled_at IS NULL AND role IN ('admin','marketer'));
DELETE FROM channel_providers WHERE NOT EXISTS
  (SELECT 1 FROM users u WHERE u.id=updated_by AND disabled_at IS NULL AND role='admin');

-- The reservation must survive a crash after handoff, including earlier
-- interrupted sends. Never automatically retry a transport exception.
ALTER TABLE channel_messages DROP CONSTRAINT channel_messages_status_check;
ALTER TABLE channel_messages ADD CONSTRAINT channel_messages_status_check
  CHECK (status IN ('sending','sent','blocked','failed','not_sent','received','unconfirmed'));
ALTER TABLE channel_messages ADD COLUMN payload_hash text;
UPDATE channel_messages SET status='unconfirmed',
  status_reason='Check provider history and review the handoff in Settings before sending again.'
  WHERE direction='outbound' AND (status='sending' OR (status='failed' AND status_reason LIKE 'Delivery failed:%Nothing was sent; try again.'));
CREATE INDEX channel_holds ON channel_messages(channel,address) WHERE status='unconfirmed';
CREATE INDEX channel_messages_linked_number ON channel_messages(address,contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX channel_consents_linked_number ON channel_consents(address,contact_id) WHERE contact_id IS NOT NULL;
