-- The public foreclosure sale check (/foreclosure/check, switched off by
-- default) keeps one row a day: how many lookups were made and how many found
-- a notice. Numbers only. No address, no lead, no client and no per-lookup
-- row is ever stored, so the table cannot say who looked up what.
--
-- Optional: the lookup answers the same without this migration; the count
-- call fails quietly until it is applied.
--
-- Service role only, like lead_partner_routings (RLS on, no policies, no
-- grants to anon/authenticated). At one small row a day it never needs pruning.
--
-- Re-runnable. Rollback:
--   drop function if exists public.bump_house_lookup(boolean);
--   drop table if exists public.house_lookup_daily;

create table if not exists public.house_lookup_daily (
  day date primary key,
  lookups integer not null default 0 check (lookups >= 0),
  matches integer not null default 0 check (matches >= 0 and matches <= lookups)
);

alter table public.house_lookup_daily enable row level security;
revoke all on public.house_lookup_daily from public, anon, authenticated;
grant select, insert, update on public.house_lookup_daily to service_role;

-- One atomic add, on the Central calendar day the CRM uses.
create or replace function public.bump_house_lookup(p_found boolean)
returns void language sql security invoker set search_path = pg_catalog as $$
  insert into public.house_lookup_daily as d (day, lookups, matches)
  values ((now() at time zone 'America/Chicago')::date, 1, case when p_found then 1 else 0 end)
  on conflict (day) do update set lookups = d.lookups + 1, matches = d.matches + excluded.matches;
$$;
revoke all on function public.bump_house_lookup(boolean) from public, anon, authenticated;
grant execute on function public.bump_house_lookup(boolean) to service_role;

notify pgrst, 'reload schema';
