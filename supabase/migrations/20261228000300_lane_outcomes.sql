-- Lane outcomes: how a ranked estate, tax sale or code case lead ended, as far
-- as the records the bots already hold can say.
--
-- foreclosure_results (20261224000100) records endings for foreclosure leads
-- with a sale date. This is the same thing for three more lanes, written by
-- lane_outcomes_bot in the bots repo from review blocks the lane bots already
-- store on the staged row. No new source is read for it.
--
-- Additive only. One small table. No existing column, row, view or function
-- changes, and nothing the daily safety check compares is touched.
--
-- One row per ranked lead. staging_id is homeowner_requests_staging.id with
-- no foreign key, like foreclosure_results and crm_calls. No name, address,
-- parcel or case number is stored: evidence is a short code from a fixed list
-- in the bots repo (for example "tax_status:removed"), and the check below
-- refuses anything that is not lower case letters, digits, "_", ":" or ".".
--
-- outcome is from a short list per lane. outcome_class is the shared reading:
--   good     the owner, or a buyer on the open market, resolved it
--   bad      it ended by force against the owner
--   neutral  it ended, and the record does not say which of those it was
--   unknown  no ending has been seen (never read as bad)
-- 'open' is always 'unknown'. An ending always has the day it was observed.
--
-- first_ranked_on is the first ranked list the tracker saw the lead on.
-- open rows are looked at again on next_check_on.
--
-- Service role only, like foreclosure_results (RLS on, no policies, no grants
-- to anon or authenticated). No delete grant: a row is corrected, not removed.
--
-- Re-runnable. Rollback:
--   drop table if exists public.lane_outcomes;

create table if not exists public.lane_outcomes (
  staging_id uuid primary key,
  pipeline_lead_key text not null check (length(pipeline_lead_key) between 1 and 80),
  lane text not null,
  bot_source text not null check (length(bot_source) between 1 and 60),
  county text check (county is null or length(county) <= 60),
  first_ranked_on date not null,
  outcome text not null default 'open',
  outcome_class text not null default 'unknown' check (outcome_class in ('good', 'bad', 'neutral', 'unknown')),
  observed_on date,
  evidence text check (evidence is null or evidence ~ '^[a-z0-9_:.]{1,60}$'),
  open boolean not null default true,
  first_checked_on date not null,
  last_checked_on date not null,
  next_check_on date,
  updated_at timestamptz not null default now(),
  constraint lane_outcomes_vocabulary check ((lane, outcome) in (
    ('estate', 'open'), ('estate', 'transferred'), ('estate', 'sold_listed'), ('estate', 'estate_closed'), ('estate', 'duplicate_row'),
    ('tax', 'open'), ('tax', 'sold_at_tax_sale'), ('tax', 'removed_before_sale'), ('tax', 'sale_date_passed'),
    ('code', 'open'), ('code', 'complied'), ('code', 'case_closed'), ('code', 'request_closed'), ('code', 'docket_removed'),
    ('code', 'not_a_case'))),
  constraint lane_outcomes_open_is_unknown check (outcome <> 'open' or outcome_class = 'unknown'),
  constraint lane_outcomes_ending_has_a_day check (outcome = 'open' or observed_on is not null),
  constraint lane_outcomes_ending_is_closed check (outcome = 'open' or not open),
  constraint lane_outcomes_check_order check (last_checked_on >= first_checked_on)
);

-- The tracker's one recurring read: open rows that are due, soonest first.
create index if not exists lane_outcomes_due_idx on public.lane_outcomes (next_check_on) where open;

alter table public.lane_outcomes enable row level security;
revoke all on public.lane_outcomes from public, anon, authenticated, service_role;
grant select, insert, update on public.lane_outcomes to service_role;

notify pgrst, 'reload schema';
