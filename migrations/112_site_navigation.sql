-- C06. One opt-in navigation tree per publishing host. Keep the previous
-- version available for review and rollback. Existing pages have no menu.
CREATE TABLE IF NOT EXISTS site_navigation (
  scope text PRIMARY KEY,
  domain_id uuid REFERENCES site_domains(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  config jsonb NOT NULL,
  previous jsonb,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (scope = coalesce(domain_id::text, 'workspace'))
);

-- A page moved to a different domain must no longer serve at the former root.
UPDATE site_domains d SET home_page_id = NULL WHERE d.home_page_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM landing_pages p WHERE p.id=d.home_page_id AND p.domain_id=d.id);
