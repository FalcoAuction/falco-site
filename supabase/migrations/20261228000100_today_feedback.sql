-- Verdicts on Today's five: what the operator thought of each lead the page
-- picked, given with one tap on the card.
--
-- Additive only. One small table. No existing column, row, view or function
-- changes.
--
-- crm_today_feedback is append-only: the service role may select and insert,
-- never update or delete. A changed mind is a new row, and the newest row for
-- a lead on a day is the verdict that counts.
--
-- day is the Central calendar day the verdict was given on. lead_id is the
-- staged record (homeowner_requests_staging.id) and pipeline_lead_key its
-- lead key; neither is a foreign key, so the log outlives a record that is
-- later removed. reason is asked only with verdict 'wrong', and the check
-- holds the two together.
--
-- The columns from card_position on are a snapshot of what decided the card
-- at that moment: where it stood on the page, its rank on the ranked list and
-- that list's day, the days to the sale, and the sale window, proof and value
-- buckets and the next action from src/lib/autopilot.ts. They are written by
-- the server from its own reading of the list, so later analysis does not
-- have to work them out again from records that have since changed.
--
-- A verdict is a note about a pick. Nothing reads this table to hold, hide or
-- re-rank a lead, except that a lead marked 'wrong' is set aside from the
-- page for the rest of that same day.
--
-- Service role only, like lead_partner_events (RLS on, no policies, no grants
-- to anon or authenticated).
--
-- Re-runnable. Rollback:
--   drop table if exists public.crm_today_feedback;

create table if not exists public.crm_today_feedback (
  id uuid primary key default gen_random_uuid(),
  recorded_by text not null check (length(recorded_by) between 1 and 80),
  created_at timestamptz not null default now(),
  day date not null,
  lead_id uuid not null,
  pipeline_lead_key text not null check (length(pipeline_lead_key) between 1 and 300),
  verdict text not null check (verdict in ('worked', 'no_time', 'wrong')),
  reason text check (reason in
    ('already_handled', 'bad_value', 'owner_unreachable', 'not_an_opportunity', 'wrong_record', 'other')),
  note text not null default '' check (length(note) <= 280),
  card_position smallint not null check (card_position between 1 and 5),
  lead_rank integer not null check (lead_rank >= 0),
  ranked_day date,
  days_to_sale integer,
  sale_window text not null check (sale_window in ('in_window', 'later', 'none', 'too_close')),
  proof text not null check (proof in ('owner_and_address', 'owner_only', 'address_only', 'neither')),
  value_flag text not null check (value_flag in ('sound', 'flagged', 'none')),
  next_action text not null check (next_action in
    ('confirm_owner', 'confirm_address', 'pull_notice', 'check_value', 'follow_firm', 'call_owner', 'route_firm')),
  check ((verdict = 'wrong') = (reason is not null))
);

-- The page and the route read by day, newest first.
create index if not exists crm_today_feedback_day_idx on public.crm_today_feedback (day, created_at desc);
-- Another module reads the verdicts of the leads it already holds, by key.
create index if not exists crm_today_feedback_key_idx on public.crm_today_feedback (pipeline_lead_key, created_at desc);

alter table public.crm_today_feedback enable row level security;
revoke all on public.crm_today_feedback from public, anon, authenticated, service_role;
grant select, insert on public.crm_today_feedback to service_role;

notify pgrst, 'reload schema';
