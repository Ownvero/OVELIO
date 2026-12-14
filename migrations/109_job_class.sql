CREATE INDEX jobs_ready_by_kind ON jobs (kind, run_at, id)
  WHERE status IN ('pending', 'working');
