BEGIN;
-- Reuse the protected importer; only authorize the new scheduled collector identity.
ALTER TABLE public.asset_worker_jobs DROP CONSTRAINT asset_worker_jobs_job_check;
ALTER TABLE public.asset_worker_jobs ADD CONSTRAINT asset_worker_jobs_job_check
  CHECK (job IN ('muse','hbg','elite','tj','stowers','tworld','loch','levys','closures'));
COMMIT;
