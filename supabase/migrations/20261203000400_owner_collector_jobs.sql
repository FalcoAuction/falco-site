BEGIN;
-- Extend the scheduled sources without changing the protected CRM import function.
ALTER TABLE public.asset_worker_jobs DROP CONSTRAINT asset_worker_jobs_job_check;
ALTER TABLE public.asset_worker_jobs ADD CONSTRAINT asset_worker_jobs_job_check
  CHECK (job IN ('muse','hbg','elite','tj','stowers','tworld','loch','levys'));
COMMIT;
