-- Keep the immutable content and dedupe key, but check the current linked
-- record when creating, counting, opening or marking a notification.
ALTER TABLE notifications
  ADD COLUMN contact_id bigint,
  ADD COLUMN company_id bigint,
  ADD COLUMN deal_id uuid,
  ADD COLUMN task_id uuid,
  ADD COLUMN appointment_id uuid;

UPDATE notifications n SET task_id=t.id FROM tasks t WHERE n.kind IN ('task.assigned','task.reminder')
 AND split_part(n.dedupe_key,':',2)=t.id::text;
UPDATE notifications n SET deal_id=d.id FROM deals d WHERE n.kind='deal.won' AND n.dedupe_key='deal.won:' || d.id;
UPDATE notifications n SET contact_id=e.contact_id,company_id=e.company_id,deal_id=e.deal_id FROM events e
 WHERE n.kind IN ('flow.failed','form.lead','quote.viewed','quote.accepted','quote.declined','payment.succeeded','payment.failed')
 AND n.dedupe_key=n.kind || ':' || e.id;
UPDATE notifications n SET appointment_id=a.id FROM calendar_appointments a
 WHERE n.kind='calendar.conflict' AND n.href='/sales/calendar#meeting-' || a.id;

-- The private calendar subscription is itself a credential. Demotion and
-- reactivation require fresh consent, even when the same host is reinstated.
CREATE FUNCTION retire_calendar_grants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM calendar_feeds WHERE owner_id=NEW.id;
  UPDATE calendar_connections SET access_token_enc='', refresh_token_enc='', access_expires_at=now(),
    health='unavailable', revision=gen_random_uuid() WHERE user_id=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER calendar_host_revoked AFTER UPDATE OF role,disabled_at ON users
 FOR EACH ROW WHEN (NEW.disabled_at IS NOT NULL OR NEW.role='analyst')
 EXECUTE FUNCTION retire_calendar_grants();

-- Flow counts on a campaign must have the same visibility as their source.
CREATE VIEW ownvero_crm_reports.journey_enrolments AS
 SELECT e.* FROM public.journey_enrolments e CROSS JOIN ownvero_crm_reports.viewer v
 WHERE public.crm_record_visible(v.id,NULL,e.contact_id,NULL,e.deal_id,NULL)
 AND (e.trigger_event_id IS NULL OR EXISTS
   (SELECT 1 FROM ownvero_crm_reports.events ev WHERE ev.id=e.trigger_event_id));
