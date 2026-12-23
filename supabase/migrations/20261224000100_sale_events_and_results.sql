-- Sale date changes, and how each advertised foreclosure ended.
--
-- 1. sale_date_events: append-only. Several bots replace trustee_sale_date on
--    a staged lead in place (Mackie Wolf, Brock & Scott, Rubin Lublin, the
--    Memphis calendar, the pre-foreclosure review), and sync_sale_dates()
--    then copies the new date to the live lead. Only one of them kept the
--    earlier date. The trigger records the old and new date whichever bot
--    wrote it, so no bot has to remember to. Trustee sales only: a county
--    moving its tax sale would otherwise add a row per tract.
--    The other kinds are written by src/bots/sale_date_watch_bot.py. A
--    listing that left a list is 'not_listed', never cancelled.
--    event_key keeps one row per change however often a bot runs.
-- 2. foreclosure_results: one row per ranked lead with a trustee sale date.
--    Written by src/bots/foreclosure_results_bot.py. 'pending' means the sale
--    has not happened yet; 'unknown' is the honest default after it passes.
-- 3. trustee_deeds: completed trustee's deeds two counties list in full
--    (Shelby Register, Metro Nashville parcels), and whether we held a
--    foreclosure lead there first. Same bot, once a week.
--
-- staging_id has no foreign key, like lead_partner_routings: staging rows are
-- re-staged by the bots. No owner name, phone or payload is copied; buyer is
-- the grantee printed on the deed.
--
-- Service role only. Additive and re-runnable. Rollback:
--   drop trigger if exists staging_sale_date_moved on public.homeowner_requests_staging;
--   drop function if exists public.record_sale_date_move();
--   drop table if exists public.sale_date_events, public.foreclosure_results, public.trustee_deeds;

create table if not exists public.sale_date_events (
  id bigint generated always as identity primary key,
  event_key text not null unique,
  staging_id uuid not null,
  kind text not null check (kind in ('moved', 'postponed', 'cancelled', 'not_listed')),
  old_date date,
  new_date date,
  source text not null,
  seen_at timestamptz not null default now()
);
create index if not exists sale_date_events_staging_idx on public.sale_date_events (staging_id, seen_at desc);
create index if not exists sale_date_events_recent_idx on public.sale_date_events (seen_at desc);

create table if not exists public.foreclosure_results (
  staging_id uuid primary key,
  bot_source text not null,
  county text,
  first_sale_date date not null,
  sale_date date not null,
  moved_count integer not null default 0,
  first_seen_on date,
  first_ranked_on date not null,
  last_ranked_on date not null,
  best_rank integer not null,
  outcome text not null default 'pending' check (outcome in
    ('pending', 'unknown', 'moved', 'sold_lender', 'sold_third_party', 'sold_buyer_unclear', 'ownership_changed')),
  reason text,
  buyer text,
  price numeric,
  deed_date date,
  recorded_on date,
  evidence_source text,
  evidence_ref text,
  open boolean not null default true,
  checks integer not null default 0,
  last_checked_on date,
  next_check_on date,
  updated_at timestamptz not null default now()
);
create index if not exists foreclosure_results_open_idx on public.foreclosure_results (staging_id) where open;
create index if not exists foreclosure_results_ranked_idx on public.foreclosure_results (last_ranked_on desc);

create table if not exists public.trustee_deeds (
  county text not null,
  instrument text not null,
  recorded_on date not null,
  deed_date date,
  address text,
  price numeric,
  buyer_kind text not null check (buyer_kind in ('lender', 'third_party', 'unclear')),
  lead_check text not null check (lead_check in ('had', 'missed', 'unclear')),
  staging_id uuid,
  checked_on date not null,
  primary key (county, instrument)
);
create index if not exists trustee_deeds_recorded_idx on public.trustee_deeds (recorded_on desc);

alter table public.sale_date_events enable row level security;
alter table public.foreclosure_results enable row level security;
alter table public.trustee_deeds enable row level security;
revoke all on public.sale_date_events, public.foreclosure_results, public.trustee_deeds from public, anon, authenticated;
grant select, insert on public.sale_date_events to service_role;
grant select, insert, update on public.foreclosure_results, public.trustee_deeds to service_role;

-- A failure here must never block a bot's date update, so it only warns.
create or replace function public.record_sale_date_move() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.sale_date_events (event_key, staging_id, kind, old_date, new_date, source)
  values (new.id::text || '|moved|' || to_char(old.trustee_sale_date, 'YYYY-MM-DD') || '|' || to_char(new.trustee_sale_date, 'YYYY-MM-DD'),
    new.id, 'moved', old.trustee_sale_date, new.trustee_sale_date,
    coalesce(case when new.phone_metadata->'notice_tracking' is distinct from old.phone_metadata->'notice_tracking'
      then new.phone_metadata->'notice_tracking'->>'last_seen_by' end, new.bot_source, 'unknown'))
  on conflict (event_key) do nothing;
  return null;
exception when others then
  raise warning 'sale date move not recorded: %', sqlstate;
  return null;
end $$;
revoke all on function public.record_sale_date_move() from public, anon, authenticated;

drop trigger if exists staging_sale_date_moved on public.homeowner_requests_staging;
create trigger staging_sale_date_moved after update of trustee_sale_date on public.homeowner_requests_staging
for each row when (old.trustee_sale_date is not null and new.trustee_sale_date is not null
  and old.trustee_sale_date <> new.trustee_sale_date
  and new.staging_status is distinct from 'rejected'
  and upper(new.distress_type) in ('PRE_FORECLOSURE', 'PREFORECLOSURE', 'TRUSTEE_NOTICE', 'FORECLOSURE', 'NOTICE_OF_DEFAULT', 'NOD',
    'SUBSTITUTION_OF_TRUSTEE', 'SOT', 'LIS_PENDENS'))
execute function public.record_sale_date_move();
