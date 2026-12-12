-- O3C-14..18. Existing drafts keep their current audience and never opt into public sharing or recurrence.
ALTER TABLE newsletter_drafts
  ADD COLUMN IF NOT EXISTS excluded_list_ids integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS public_archive boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repeat_weeks integer NOT NULL DEFAULT 0 CHECK (repeat_weeks IN (0,1,2,4)),
  ADD COLUMN IF NOT EXISTS previous_edition_id uuid REFERENCES newsletter_drafts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archived_from text,
  ADD COLUMN IF NOT EXISTS snapshot_list_id integer;
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_edition_once ON newsletter_drafts(previous_edition_id);
