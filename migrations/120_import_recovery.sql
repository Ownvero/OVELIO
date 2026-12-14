-- Pre-upgrade jobs have no provable delegation version. The new worker retires
-- them as failed on claim, preserving confirmed changes for review.
ALTER TABLE contact_imports ADD COLUMN started_access_version bigint,
  ADD COLUMN run_id uuid,
  ADD COLUMN paged boolean NOT NULL DEFAULT false;
ALTER TABLE contact_import_changes ADD COLUMN requested_fields jsonb,
  ADD COLUMN reserved_at timestamptz,
  ADD COLUMN reconciled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN reconciled_at timestamptz;
CREATE INDEX import_address_history ON contact_import_changes(email_key,revision);
CREATE TABLE contact_import_pages (
  import_id uuid NOT NULL REFERENCES contact_imports(id) ON DELETE CASCADE,
  first_index integer NOT NULL CHECK(first_index >= 0),
  body text NOT NULL,
  PRIMARY KEY(import_id,first_index)
);
CREATE INDEX jobs_import_lane ON jobs ((payload->>'lane'),run_at,id)
  WHERE kind='contact_import' AND status IN ('pending','working');
