-- The operator who starts the job can differ from the original uploader.
ALTER TABLE contact_imports ADD COLUMN started_by uuid REFERENCES users(id) ON DELETE SET NULL;
UPDATE contact_imports SET started_by = created_by WHERE status IN ('queued','running');

-- A reserved row survives ambiguous engine failures. Only a confirmed after-image
-- can be restored. The import id and CSV row form the retry key.
CREATE TABLE contact_import_changes (
  import_id uuid NOT NULL REFERENCES contact_imports(id) ON DELETE CASCADE,
  row_number integer NOT NULL CHECK (row_number >= 2),
  revision bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  email_key text NOT NULL,
  contact_id bigint,
  was_created boolean NOT NULL,
  before_fields jsonb NOT NULL,
  after_fields jsonb,
  consent_event text,
  applied_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  restored_fields integer NOT NULL DEFAULT 0,
  withdrawn boolean NOT NULL DEFAULT false,
  conflicts text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (import_id, row_number),
  CHECK (applied_at IS NULL OR contact_id IS NOT NULL)
);
CREATE INDEX contact_import_pending ON contact_import_changes (import_id, row_number)
  WHERE applied_at IS NOT NULL AND reviewed_at IS NULL;
CREATE INDEX contact_import_provenance ON contact_import_changes (contact_id, revision);
CREATE INDEX consent_events_address_latest ON consent_events (email_key, id DESC);
