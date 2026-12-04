BEGIN;
-- Reuse the fenced checkpoint and protected importer, including evidence in job state.
-- No existing contacts, operator notes, WARN records or matching rules are changed.
ALTER TABLE public.asset_worker_jobs DROP CONSTRAINT asset_worker_jobs_job_check;
ALTER TABLE public.asset_worker_jobs ADD CONSTRAINT asset_worker_jobs_job_check
  CHECK (job IN ('muse','hbg','elite','tj','stowers','tworld','loch','levys','closures','liquidations'));
COMMIT;
