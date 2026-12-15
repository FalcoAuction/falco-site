-- Leads routed to an auction firm from the CRM lead record. One row per
-- hand-off: which firm, when, by whom, a note, and the firm's answer once it
-- comes back. Additive only. dialer_lead_workflow and its statuses are not
-- touched, so the dialer, the nightly ranking and the pretrace open-workflow
-- list read exactly what they read before.
--
-- firm_slug is a slug from src/lib/auction-firms (the /crm/firms list lives
-- in code, not in a table, so there is no foreign key). firm_name is copied
-- at routing time so history still reads right if a firm is renamed.
-- staging_id is homeowner_requests_staging.id with no foreign key, like
-- crm_calls: staging rows are re-staged by the bots.
--
-- Service role only, like crm_calls and the dialer tables (RLS on, no
-- policies, no grants to anon/authenticated). The site reads and writes this
-- table through supabaseAdmin behind the CRM admin session.
--
-- Idempotency: a lead has at most one open (unanswered) routing per firm, so
-- a double click cannot write two rows.
--
-- Re-runnable. Rollback:
--   drop table if exists public.lead_partner_routings;

create table if not exists public.lead_partner_routings (
  id uuid primary key default gen_random_uuid(),
  staging_id uuid not null,
  listing_slug text,
  firm_slug text not null,
  firm_name text not null,
  note text not null default '',
  routed_by text not null,
  routed_at timestamptz not null default now(),
  outcome text check (outcome in ('accepted', 'declined', 'no_response')),
  outcome_note text not null default '',
  outcome_by text,
  outcome_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists lead_partner_routings_staging_idx on public.lead_partner_routings (staging_id, routed_at desc);
create index if not exists lead_partner_routings_recent_idx on public.lead_partner_routings (routed_at desc);
create unique index if not exists lead_partner_routings_open_idx on public.lead_partner_routings (staging_id, firm_slug)
  where outcome is null;

alter table public.lead_partner_routings enable row level security;
revoke all on public.lead_partner_routings from public, anon, authenticated;
grant select, insert, update on public.lead_partner_routings to service_role;
