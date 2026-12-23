-- Contractor jobs desk (/crm/jp-pro): jobs and companies Patrick calls on a
-- contractor's behalf. Kept apart from homeowner_requests on purpose, so none
-- of these people enter FALCO's own scoring, calls, texts or letters.
--
-- Additive only: two new small tables, nothing existing changes. The lead rows
-- hold names and phone numbers and are loaded straight into the database,
-- never through this public repo.
--
-- Service role only.
--
-- Re-runnable. Rollback:
--   drop table if exists public.contractor_lead_log;
--   drop table if exists public.contractor_leads;

create table if not exists public.contractor_leads (
  id text primary key check (id ~ '^[a-z0-9-]{3,90}$'),
  kind text not null check (kind in ('builder', 'restoration', 'homeowner', 'permit', 'flipper', 'roof')),
  script text not null check (script in ('builder', 'restoration', 'homeowner', 'flipper', 'sub', 'permit_owner', 'roof')),
  rank smallint not null default 999,
  name text not null,
  first_name text not null default '',
  place text not null default '',
  street text not null default '',
  job text not null default '',
  stat text not null default '',
  stat_label text not null default '',
  why text not null default '',
  ask_for text not null default '',
  opener text not null default '',
  caution text not null default '',
  mail_to text not null default '',
  no_knock boolean not null default false,
  phones jsonb not null default '[]'::jsonb check (jsonb_typeof(phones) = 'array'),
  facts jsonb not null default '[]'::jsonb check (jsonb_typeof(facts) = 'array'),
  stage text not null default 'new' check (stage in ('new', 'tried', 'talking', 'meeting', 'bidding', 'won', 'lost', 'do_not_contact')),
  next_on date,
  dnc_checked_on date,
  last_touch_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contractor_lead_log (
  id bigint generated always as identity primary key,
  lead_id text not null references public.contractor_leads (id) on delete cascade,
  what text not null check (length(what) between 1 and 80),
  note text not null default '' check (length(note) <= 2000),
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists contractor_lead_log_lead_idx on public.contractor_lead_log (lead_id, created_at desc);

alter table public.contractor_leads enable row level security;
alter table public.contractor_lead_log enable row level security;
revoke all on public.contractor_leads, public.contractor_lead_log from public, anon, authenticated;
grant select, insert, update on public.contractor_leads to service_role;
grant select, insert on public.contractor_lead_log to service_role;

notify pgrst, 'reload schema';
