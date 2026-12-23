-- Report-only namespace. Never change a role or database default search_path.
-- The report transaction supplies an authenticated, active principal and resets
-- both settings on COMMIT/ROLLBACK. Without a principal the views are empty.
CREATE SCHEMA ownvero_crm_reports;
CREATE VIEW ownvero_crm_reports.viewer AS
 SELECT id, role FROM public.users
 WHERE id=nullif(current_setting('ownvero_crm.report_viewer', true),'')::uuid AND disabled_at IS NULL;

-- Resolve the policy against the canonical relations even under the report path.
ALTER FUNCTION public.crm_party_visible(uuid,uuid,bigint,bigint) SET search_path = pg_catalog, public;
ALTER FUNCTION public.crm_deal_visible(uuid,uuid) SET search_path = pg_catalog, public;
ALTER FUNCTION public.crm_record_visible(uuid,uuid,bigint,bigint,uuid,uuid) SET search_path = pg_catalog, public;

CREATE VIEW ownvero_crm_reports.record_owners AS
 SELECT r.* FROM public.record_owners r CROSS JOIN ownvero_crm_reports.viewer v
 WHERE v.role='admin' OR r.owner_id=v.id;

CREATE VIEW ownvero_crm_reports.deals AS
 SELECT d.* FROM public.deals d CROSS JOIN ownvero_crm_reports.viewer v
 WHERE v.role='admin' OR public.crm_deal_visible(v.id,d.id);

CREATE VIEW ownvero_crm_reports.deal_stage_history AS
 SELECT h.* FROM public.deal_stage_history h JOIN ownvero_crm_reports.deals d ON d.id=h.deal_id;

CREATE VIEW ownvero_crm_reports.deal_contacts AS
 SELECT dc.* FROM public.deal_contacts dc JOIN ownvero_crm_reports.deals d ON d.id=dc.deal_id;

CREATE VIEW ownvero_crm_reports.tasks AS
 SELECT t.* FROM public.tasks t CROSS JOIN ownvero_crm_reports.viewer v
 WHERE v.role='admin' OR (public.crm_party_visible(v.id,t.assignee_id,t.contact_id,t.company_id)
   AND public.crm_deal_visible(v.id,t.deal_id));

-- Keep private mailbox content out of workspace reports, including for admins.
CREATE VIEW ownvero_crm_reports.messages AS
 SELECT m.* FROM public.messages m CROSS JOIN ownvero_crm_reports.viewer v
 WHERE m.mailbox_id IS NULL AND (v.role='admin' OR
   ((m.contact_id IS NOT NULL OR m.created_by=v.id) AND NOT EXISTS
      (SELECT 1 FROM public.record_owners r WHERE r.object='contact' AND r.record_id=m.contact_id AND r.owner_id<>v.id)));

CREATE VIEW ownvero_crm_reports.events AS
 SELECT e.* FROM public.events e CROSS JOIN ownvero_crm_reports.viewer v
 WHERE e.mailbox_id IS NULL AND (v.role='admin' OR (
   NOT EXISTS (SELECT 1 FROM public.record_owners r WHERE r.object='contact' AND r.record_id=e.contact_id AND r.owner_id<>v.id)
   AND NOT EXISTS (SELECT 1 FROM public.record_owners r WHERE r.object='company' AND r.record_id=e.company_id AND r.owner_id<>v.id)
   AND (e.deal_id IS NULL OR public.crm_deal_visible(v.id,e.deal_id))
   AND (e.entity_type IS DISTINCT FROM 'task' OR EXISTS
      (SELECT 1 FROM ownvero_crm_reports.tasks t WHERE t.id::text=e.entity_id))
 ));
