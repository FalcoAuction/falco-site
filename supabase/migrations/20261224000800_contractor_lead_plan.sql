-- One script per job (/crm/jp-pro): what to open with, what still needs finding
-- out, and the pushback that job is likely to get. The words are lead data, so
-- they are loaded straight into the database, never through this public repo.
--
-- Additive only: one nullable column. A lead without a plan keeps the general
-- script for its type.
--
-- Re-runnable. Rollback:
--   alter table public.contractor_leads drop column if exists plan;

alter table public.contractor_leads add column if not exists plan jsonb
  check (plan is null or jsonb_typeof(plan) = 'object');

notify pgrst, 'reload schema';
