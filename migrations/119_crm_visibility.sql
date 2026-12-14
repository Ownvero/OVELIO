-- C14. One predicate for directory links, related deals, tasks and their projections.
-- STABLE reads the current statement's snapshot. The console supplies an authenticated
-- user ID, never an owner id or role from the filter being evaluated.
CREATE FUNCTION crm_party_visible(viewer uuid, owner_user uuid, contact bigint, company bigint)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT (owner_user IS NULL OR owner_user = viewer)
    AND NOT EXISTS (SELECT 1 FROM record_owners r WHERE r.object='contact' AND r.record_id=contact AND r.owner_id<>viewer)
    AND NOT EXISTS (SELECT 1 FROM record_owners r WHERE r.object='company' AND r.record_id=company AND r.owner_id<>viewer)
$$;

CREATE FUNCTION crm_deal_visible(viewer uuid, deal uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT deal IS NULL OR EXISTS (
    SELECT 1 FROM deals d WHERE d.id=deal
      AND crm_party_visible(viewer, d.owner_id, d.contact_id, d.company_id)
      AND NOT EXISTS (
        SELECT 1 FROM deal_contacts dc JOIN record_owners r ON r.object='contact' AND r.record_id=dc.contact_id
        WHERE dc.deal_id=deal AND r.owner_id<>viewer
      )
  )
$$;

CREATE FUNCTION crm_record_visible(viewer uuid, owner_user uuid, contact bigint, company bigint, deal uuid, task uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM users u WHERE u.id=viewer AND u.disabled_at IS NULL AND (
      u.role='admin' OR (
        crm_party_visible(viewer, owner_user, contact, company)
        AND crm_deal_visible(viewer, deal)
        AND (task IS NULL OR EXISTS (
          SELECT 1 FROM tasks t WHERE t.id=task
            AND crm_party_visible(viewer, t.assignee_id, t.contact_id, t.company_id)
            AND crm_deal_visible(viewer, t.deal_id)
        ))
      )
    )
  )
$$;
