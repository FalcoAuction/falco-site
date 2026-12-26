-- Partner outcome log: what an auction firm did with a lead after accepting
-- it, and the earlier answer when a lead is reopened or sent again.
--
-- Additive only. Two small tables, one function and one trigger on
-- lead_partner_routings. No existing column, row, view or function changes.
--
-- lead_partner_events is append-only: the service role may select and insert,
-- never update or delete. A mistake is fixed by a new row whose "corrects"
-- names the row it replaces, so what was first typed in stays on record.
-- kind 'withdrawn' is a correction that puts nothing in its place.
-- firm_slug and staging_id are copied from the routing so the scorecard reads
-- one firm by date without a join. amount is a sale price and nothing else:
-- the check allows it only on kind 'sold', and it is never required.
--
-- lead_partner_answer_history is filled by the trigger below, never by the
-- site. A trigger, not site code, because the answer is written from three
-- places today (the CRM route, the desk, and anything run by hand in SQL) and
-- a fourth would have to remember to copy first. changed_to is the answer
-- that replaced it; null means the routing was reopened.
--
-- The trigger reads the window columns of migration 20261224000500 through
-- to_jsonb, so it also works where that migration is missing. Everything it
-- does sits inside an exception block: if the copy fails, the update of the
-- routing still goes through and a warning is logged.
--
-- Service role only, like lead_partner_routings (RLS on, no policies, no
-- grants to anon or authenticated).
--
-- Re-runnable. Rollback:
--   drop trigger if exists lead_partner_answer_history_copy on public.lead_partner_routings;
--   drop function if exists public.copy_partner_answer_history();
--   drop table if exists public.lead_partner_answer_history;
--   drop table if exists public.lead_partner_events;

create table if not exists public.lead_partner_events (
  id uuid primary key default gen_random_uuid(),
  routing_id uuid not null references public.lead_partner_routings (id),
  firm_slug text not null check (length(firm_slug) between 1 and 80),
  staging_id uuid not null,
  kind text not null check (kind in
    ('spoke_to_owner', 'agreement_signed', 'auction_scheduled', 'auction_held', 'sold', 'fell_through', 'withdrawn')),
  event_date date not null,
  amount numeric(12, 2) check (amount is null or (kind = 'sold' and amount > 0)),
  note text not null default '' check (length(note) <= 500),
  recorded_via text not null check (recorded_via in ('operator', 'desk')),
  recorded_by text not null check (length(recorded_by) between 1 and 80),
  corrects uuid references public.lead_partner_events (id),
  created_at timestamptz not null default now(),
  check (kind <> 'withdrawn' or corrects is not null),
  check (corrects is null or corrects <> id)
);

-- The one index the scorecard and the lead page read by: one firm, newest first.
create index if not exists lead_partner_events_firm_idx on public.lead_partner_events (firm_slug, created_at desc);
-- A row can be corrected once; the next fix corrects the correction. This is
-- what stops a double click from writing two corrections of the same row.
create unique index if not exists lead_partner_events_corrects_idx on public.lead_partner_events (corrects) where corrects is not null;

create table if not exists public.lead_partner_answer_history (
  id uuid primary key default gen_random_uuid(),
  routing_id uuid not null,
  firm_slug text not null,
  staging_id uuid not null,
  outcome text not null,
  pass_reason text,
  outcome_note text not null default '',
  outcome_by text,
  outcome_at timestamptz,
  respond_hours smallint,
  respond_by timestamptz,
  changed_to text,
  replaced_at timestamptz not null default now()
);

create index if not exists lead_partner_answer_history_firm_idx on public.lead_partner_answer_history (firm_slug, replaced_at desc);

alter table public.lead_partner_events enable row level security;
alter table public.lead_partner_answer_history enable row level security;
revoke all on public.lead_partner_events, public.lead_partner_answer_history from public, anon, authenticated, service_role;
grant select, insert on public.lead_partner_events, public.lead_partner_answer_history to service_role;

-- Copies the answer that is about to be replaced. Whatever goes wrong in
-- here, the write to the routing must still go through.
create or replace function public.copy_partner_answer_history() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  was jsonb;
begin
  begin
    was := to_jsonb(old);
    insert into public.lead_partner_answer_history
      (routing_id, firm_slug, staging_id, outcome, pass_reason, outcome_note, outcome_by, outcome_at, respond_hours, respond_by, changed_to)
    values (old.id, old.firm_slug, old.staging_id, old.outcome, was ->> 'pass_reason', left(coalesce(old.outcome_note, ''), 500), old.outcome_by, old.outcome_at,
      (was ->> 'respond_hours')::smallint, (was ->> 'respond_by')::timestamptz, new.outcome);
  exception when others then
    raise warning 'lead_partner_answer_history: answer not copied for routing %: %', old.id, sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.copy_partner_answer_history() from public, anon, authenticated;

-- Fires only when there was an answer and the answer, its time or who gave it
-- changes. A new note, a new window or any other write on the row copies nothing.
drop trigger if exists lead_partner_answer_history_copy on public.lead_partner_routings;
create trigger lead_partner_answer_history_copy before update on public.lead_partner_routings
for each row
when (old.outcome is not null and (new.outcome, new.outcome_at, new.outcome_by) is distinct from (old.outcome, old.outcome_at, old.outcome_by))
execute function public.copy_partner_answer_history();

notify pgrst, 'reload schema';
