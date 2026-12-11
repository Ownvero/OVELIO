-- Preserve scores when authors change questions. Existing responses and unscored forms remain ungraded.
ALTER TABLE form_submissions
  ADD COLUMN quiz_score integer,
  ADD COLUMN quiz_possible integer,
  ADD CONSTRAINT valid_quiz_score CHECK (
    (quiz_score IS NULL AND quiz_possible IS NULL) OR
    (status = 'accepted' AND quiz_score IS NOT NULL AND quiz_possible IS NOT NULL AND
      quiz_possible BETWEEN 1 AND 60000 AND quiz_score BETWEEN 0 AND quiz_possible)
  );
