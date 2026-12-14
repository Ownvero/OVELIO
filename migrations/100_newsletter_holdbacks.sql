-- B11. Zero preserves the original full-audience A/B campaign. Store identities only
-- until the second campaign is reserved or stopped. Audit counts survive erasure.
ALTER TABLE newsletter_drafts
  ADD COLUMN IF NOT EXISTS sample_percent smallint NOT NULL DEFAULT 0 CHECK (sample_percent IN (0,10,20,30,40,50)),
  ADD COLUMN IF NOT EXISTS window_hours smallint NOT NULL DEFAULT 4 CHECK (window_hours IN (1,4,12,24,48));

CREATE TABLE IF NOT EXISTS newsletter_holdbacks (
  draft_id uuid PRIMARY KEY REFERENCES newsletter_drafts(id) ON DELETE CASCADE,
  run_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  sample_id integer UNIQUE NOT NULL,
  sample_size integer NOT NULL CHECK (sample_size >= 2 AND sample_size % 2 = 0),
  held_size integer NOT NULL CHECK (held_size > 0),
  held jsonb NOT NULL,
  variants jsonb NOT NULL,
  decide_at timestamptz,
  clicks jsonb,
  winner text CHECK (winner IN ('A', 'B')),
  remainder_id integer UNIQUE,
  released integer NOT NULL DEFAULT 0 CHECK (released BETWEEN 0 AND held_size),
  state text NOT NULL DEFAULT 'sampling' CHECK (state IN ('sampling','waiting','submitting','sending','sent','stopped')),
  note text NOT NULL DEFAULT 'Waiting for the sample campaign to finish.',
  updated_at timestamptz NOT NULL DEFAULT now()
);
