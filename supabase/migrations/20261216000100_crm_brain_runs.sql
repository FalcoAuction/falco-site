-- One row per CRM brain request (bots: src/bots/crm_brain_worker.py): the
-- nightly ranking of cleared leads and the hand-check notes on unfinished
-- research. The worker writes nothing else; cost_usd is what its monthly cap
-- is counted from. Additive. Rollback: drop table public.crm_brain_runs;
begin;

create table public.crm_brain_runs (
  id bigint generated always as identity primary key,
  day date not null,
  kind text not null check (kind in ('ranking', 'research_notes')),
  model text not null,
  output jsonb not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(10, 4) not null default 0,
  created_at timestamptz not null default now()
);
create index crm_brain_runs_kind_idx on public.crm_brain_runs (kind, id desc);
create index crm_brain_runs_day_idx on public.crm_brain_runs (day);

alter table public.crm_brain_runs enable row level security;
revoke all on public.crm_brain_runs from public, anon, authenticated, service_role;
grant select, insert on public.crm_brain_runs to service_role;
revoke all on sequence public.crm_brain_runs_id_seq from public, anon, authenticated, service_role;
grant usage on sequence public.crm_brain_runs_id_seq to service_role;
create policy crm_brain_runs_read on public.crm_brain_runs for select to service_role using (true);
create policy crm_brain_runs_append on public.crm_brain_runs for insert to service_role with check (true);

commit;
