-- The kept list behind Today's five: the candidates that cleared the slow
-- checks, worked out once per Central day and read back on later page loads.
--
-- Additive only. One small table. No existing column, row, view or function
-- changes.
--
-- crm_today_snapshot holds one row per Central calendar day (day is the key),
-- so the day can never hold two lists. The page replaces the whole row in one
-- statement when it works the list out: the first load of the day, and again
-- when ranked_day (the day of the nightly ranking the list was built from) is
-- no longer the latest. Two loads at the same moment each write a whole row
-- and the last one stands.
--
-- pool is the ordered candidates, at most the forty the page looks at, each
-- with what its card shows: the list row, the proof and value buckets, the
-- lead keys of its house, and the money line in words. No notice text, no
-- phone number and no payload is copied into it, and the size check keeps a
-- row small. passed counts everyone the slow checks passed over, by reason.
-- shape is raised by the code when the kept fields change, so an older row is
-- worked out again instead of being misread.
--
-- Nothing in this table clears a lead. On every load the page reads each lead
-- it is about to show again: its record, its holds, the opt-outs of its house
-- and the call gate. The table only saves working out who the candidates are.
--
-- The load that writes today's row deletes rows more than 14 days old, so the
-- table stays at about two weeks of rows.
--
-- Service role only, like crm_today_feedback (RLS on, no policies, no grants
-- to anon or authenticated).
--
-- Re-runnable. Rollback:
--   drop table if exists public.crm_today_snapshot;

create table if not exists public.crm_today_snapshot (
  day date primary key,
  ranked_day date not null,
  computed_at timestamptz not null default now(),
  shape smallint not null check (shape >= 1),
  ranked_count integer not null check (ranked_count >= 0),
  pool jsonb not null check (jsonb_typeof(pool) = 'array' and jsonb_array_length(pool) <= 40),
  passed jsonb not null default '{}'::jsonb check (jsonb_typeof(passed) = 'object'),
  notes jsonb not null default '[]'::jsonb check (jsonb_typeof(notes) = 'array' and jsonb_array_length(notes) <= 10),
  check (octet_length(pool::text) <= 200000)
);

alter table public.crm_today_snapshot enable row level security;
revoke all on public.crm_today_snapshot from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.crm_today_snapshot to service_role;

notify pgrst, 'reload schema';
