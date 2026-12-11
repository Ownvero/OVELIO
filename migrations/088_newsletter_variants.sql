-- O3C-20. Variant B can use A's design or another email. Public reporting uses engine link counts only.
ALTER TABLE newsletter_drafts
  ADD COLUMN IF NOT EXISTS subject_b text,
  ADD COLUMN IF NOT EXISTS design_b_id uuid REFERENCES designs(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_html_b text;
