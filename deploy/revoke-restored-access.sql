-- Run offline before any app, worker or public endpoint can reach the restored DB.
-- Older snapshots may predate these features. Preserve membership and event history.
BEGIN;
DELETE FROM sessions; -- calendar OAuth requests cascade from the old login
-- Keep message, sync, meeting and automation history. A restored grant
-- must not trigger another delivery, import, mailbox sync or provider read.
SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='access_version') AS revocable \gset
\if :revocable
UPDATE users SET access_version=access_version+1;
UPDATE journey_flow_versions SET authority_revoked_at=now() WHERE authority_revoked_at IS NULL;
UPDATE crm_sequence_enrolments SET authority_revoked_at=now() WHERE status='active' AND authority_revoked_at IS NULL;
\endif
SELECT to_regclass('public.crm_mailboxes') IS NOT NULL AS has_accounts \gset
\if :has_accounts
UPDATE crm_mailboxes SET status='revoked', refresh_token_enc='', access_token_enc=NULL, access_expires_at=NULL,
 last_error='Restored offline. Reconnect after access review.', updated_at=now()
 WHERE status<>'revoked' OR refresh_token_enc<>'' OR access_token_enc IS NOT NULL;
\endif
SELECT to_regclass('public.crm_mailbox_members') IS NOT NULL AS has_shares \gset
\if :has_shares
DELETE FROM crm_mailbox_members;
\endif
SELECT to_regclass('public.crm_mailbox_routing') IS NOT NULL AS has_routing \gset
\if :has_routing
DELETE FROM crm_mailbox_routing;
UPDATE crm_mailbox_thread_team SET assignee_id=NULL WHERE assignee_id IS NOT NULL;
\endif
SELECT to_regclass('public.calendar_feeds') IS NOT NULL AS has_feeds \gset
\if :has_feeds
DELETE FROM calendar_feeds;
\endif
SELECT to_regclass('public.calendar_connections') IS NOT NULL AS has_calendars \gset
\if :has_calendars
UPDATE calendar_connections SET refresh_token_enc='',access_token_enc='',access_expires_at=now(),
 revision=gen_random_uuid(),health='unavailable' WHERE refresh_token_enc<>'' OR access_token_enc<>'';
\endif
SELECT to_regclass('public.channel_providers') IS NOT NULL AS has_channels \gset
\if :has_channels
-- Providers without valid key material require an explicit reconnection.
UPDATE channel_providers SET secrets_enc='' WHERE secrets_enc<>'';
\endif
SELECT to_regclass('public.crm_mailbox_oauth_states') IS NOT NULL AS has_mailbox \gset
\if :has_mailbox
DELETE FROM crm_mailbox_oauth_states;
\endif
SELECT to_regclass('public.analytics_api_keys') IS NOT NULL AS has_keys \gset
\if :has_keys
UPDATE analytics_api_keys SET revoked_at=now() WHERE revoked_at IS NULL;
\endif
SELECT to_regclass('public.chat_conversations') IS NOT NULL AS has_chat \gset
\if :has_chat
-- A chat visitor token is a bearer session. Retain conversations for the team.
UPDATE chat_conversations SET token_hash='revoked:' || id::text;
\endif
SELECT to_regclass('public.workspace_invitations') IS NOT NULL AS has_invites \gset
\if :has_invites
UPDATE workspace_invitations SET revoked_at=now() WHERE consumed_at IS NULL AND revoked_at IS NULL;
\endif
SELECT to_regclass('public.rev_members') IS NOT NULL AS has_portal \gset
\if :has_portal
UPDATE rev_members SET code_hash = NULL, code_expires = NULL, session_hash = NULL, session_expires = NULL;
\endif
SELECT to_regclass('public.department_members') IS NOT NULL AS has_delegations \gset
\if :has_delegations
UPDATE department_members SET delegate_until=NULL, granted_by=NULL;
\endif
SELECT to_regclass('public.agency_posts') IS NOT NULL AS has_publications \gset
\if :has_publications
UPDATE agency_posts SET status='cancelled' WHERE status='approved';
\endif
SELECT to_regclass('public.agency_members') IS NOT NULL AS has_agency \gset
\if :has_agency
DELETE FROM agency_members;
UPDATE agency_reviews SET decision='Withdrawn',decided_at=now() WHERE decision IS NULL;
\endif
SELECT to_regclass('public.inbox_connections') IS NOT NULL AS has_providers \gset
\if :has_providers
UPDATE inbox_connections SET credentials=NULL,revision=gen_random_uuid() WHERE credentials IS NOT NULL;
\endif
SELECT to_regclass('public.ownvero_rank_exports') IS NOT NULL AS has_signal \gset
\if :has_signal
UPDATE ownvero_rank_exports SET approved_version=-1 WHERE sent_at IS NULL;
\endif
SELECT to_regclass('public.newsletter_holdbacks') IS NOT NULL AS has_sample \gset
\if :has_sample
UPDATE newsletter_drafts SET status='cancelled',updated_at=now(),version=version+1
 WHERE id IN (SELECT draft_id FROM newsletter_holdbacks WHERE state IN ('sampling','waiting'));
UPDATE newsletter_holdbacks SET state='stopped',held='{}',variants='{}',updated_at=now(),
 note='Restored backup. Review delivery in both engines before creating another campaign.'
 WHERE state IN ('sampling','waiting');
\endif
COMMIT;
