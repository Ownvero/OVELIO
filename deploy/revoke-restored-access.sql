-- Run offline before any app, worker or public endpoint can reach the restored DB.
-- Older snapshots may predate these features. Preserve membership and event history.
BEGIN;
DELETE FROM sessions; -- calendar OAuth requests cascade from the old login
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
SELECT to_regclass('public.signal_exports') IS NOT NULL AS has_signal \gset
\if :has_signal
UPDATE signal_exports SET approved_version=-1 WHERE sent_at IS NULL;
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
