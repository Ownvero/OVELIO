-- C14/C29. Run only against the disposable PostgreSQL upgrade rehearsal.
INSERT INTO sessions(token_hash, user_id, expires_at)
SELECT 'session-probe', id, now() + interval '1 hour' FROM users WHERE email='owner@example.test';
INSERT INTO calendar_oauth_requests(user_id, provider, state_hash, session_hash, code_verifier, redirect_uri, expires_at)
SELECT user_id, 'google', 'state-probe', token_hash, 'calendar-verifier', 'https://example.test', expires_at
FROM sessions WHERE token_hash='session-probe';
INSERT INTO crm_mailbox_oauth_states(state, provider, user_id, code_verifier)
SELECT 'pending-probe', 'google', user_id, 'mail-verifier' FROM sessions WHERE token_hash='session-probe';
INSERT INTO analytics_api_keys(name, key_prefix, key_hash) VALUES ('probe', 'probe', 'key-probe');
INSERT INTO chat_conversations(token_hash, origin, ip_hash) VALUES ('chat-probe','https://example.test','ip-probe');
INSERT INTO workspace_invitations(issued_by,email,role,digest)
SELECT user_id, 'invite@example.test','analyst','pending-probe' FROM sessions WHERE token_hash='session-probe';
INSERT INTO rev_members(contact_id,email,name,code_hash,code_expires,session_hash,session_expires)
VALUES (42,'portal@example.test','Portal','test-code',now() + interval '1 day','test-token',now() + interval '1 day');

INSERT INTO crm_mailboxes(user_id,provider,email,refresh_token_enc,access_token_enc)
 SELECT user_id,'google','restore-mailbox@example.test','refresh-probe','access-probe' FROM sessions WHERE token_hash='session-probe';
INSERT INTO calendar_hosts(user_id) SELECT user_id FROM sessions WHERE token_hash='session-probe' ON CONFLICT DO NOTHING;
INSERT INTO calendar_feeds(owner_id,token_hash) SELECT user_id,'feed-probe' FROM sessions WHERE token_hash='session-probe';
INSERT INTO calendar_connections(user_id,provider,calendar_ref,access_token_enc,refresh_token_enc,access_expires_at)
 SELECT user_id,'google','test-calendar','test-access','test-refresh',now()+interval '1 hour' FROM sessions WHERE token_hash='session-probe';
INSERT INTO channel_providers(provider,secrets_enc,updated_by)
 SELECT 'twilio','test-grant',user_id FROM sessions WHERE token_hash='session-probe';
\ir ../../deploy/revoke-restored-access.sql
\ir ../../deploy/revoke-restored-access.sql

DO $$
BEGIN
  IF EXISTS (SELECT FROM sessions)
     OR EXISTS (SELECT FROM calendar_feeds)
     OR NOT EXISTS (SELECT FROM channel_providers WHERE provider='twilio' AND secrets_enc='')
     OR EXISTS (SELECT FROM journey_flow_versions WHERE authority_revoked_at IS NULL)
     OR NOT EXISTS (SELECT FROM crm_mailboxes WHERE email='restore-mailbox@example.test' AND status='revoked'
                    AND refresh_token_enc='' AND access_token_enc IS NULL)
     OR NOT EXISTS (SELECT FROM calendar_connections WHERE calendar_ref='test-calendar' AND health='unavailable'
                    AND refresh_token_enc='' AND access_token_enc='')
     OR EXISTS (SELECT FROM calendar_oauth_requests)
     OR EXISTS (SELECT FROM crm_mailbox_oauth_states)
     OR NOT EXISTS (SELECT FROM analytics_api_keys WHERE key_hash='key-probe' AND revoked_at IS NOT NULL)
     OR NOT EXISTS (SELECT FROM chat_conversations WHERE ip_hash='ip-probe' AND token_hash <> 'chat-probe')
     OR NOT EXISTS (SELECT FROM workspace_invitations WHERE digest='pending-probe' AND revoked_at IS NOT NULL)
     OR NOT EXISTS (SELECT FROM rev_members WHERE contact_id=42 AND code_hash IS NULL AND code_expires IS NULL
                    AND session_hash IS NULL AND session_expires IS NULL) THEN
    RAISE EXCEPTION 'A pre-restore credential remained active or its history was lost';
  END IF;
END $$;
