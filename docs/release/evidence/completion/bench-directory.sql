-- Use only on a stopped stack's disposable synthetic database clone.
-- Keep all workers, campaign processors and outbound delivery disconnected.
START TRANSACTION;
INSERT INTO leads (is_published, date_added, date_identified, firstname, lastname, email, points)
SELECT 1, TIMESTAMPADD(SECOND,seq,'2025-01-01'), TIMESTAMPADD(SECOND,seq,'2025-01-01'),
       'Synthetic', CONCAT('Directory',LPAD(seq,6,'0')),
       CONCAT('ovbench',LPAD(seq,6,'0'),'@example.test'), MOD(seq,80)
FROM seq_1_to_100000
WHERE (SELECT COUNT(*) FROM leads) = 24
  AND NOT EXISTS (SELECT 1 FROM leads WHERE email LIKE 'ovbench%@example.test');
SELECT ROW_COUNT() AS inserted;
COMMIT;
SELECT COUNT(*) AS visible, COUNT(DISTINCT email) AS distinct_emails FROM leads WHERE date_identified IS NOT NULL;
