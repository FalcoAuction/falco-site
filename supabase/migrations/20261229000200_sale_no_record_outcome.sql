-- One more ending for foreclosure_results: 'no_sale_recorded'.
--
-- After a sale date passes, the bots ask the county record on set days for
-- about 120 days (src/bots/_foreclosure_outcome.py, CHECK_DAYS). 'unknown'
-- covered two different things: rows where the record could not be read or
-- matched, and rows where the last check read the county's own record and it
-- held no deed from the sale date on. The second is a fact about the record,
-- so it gets its own value. It says what the record shows, not why: a
-- postponed, cancelled or reinstated sale and a deed not recorded yet all
-- look the same. It is never a sale, and a deed found later still replaces
-- it with a sold outcome.
--
-- 1. The outcome list gains the value.
-- 2. A second check keeps the value honest whoever writes it: only on a row
--    whose checks have ended (not open), whose reason is still the last
--    check's 'no_deed_found', whose last check is on or after day 120, and
--    which holds no buyer and no deed date. A row never read ('not_checked',
--    'source_not_read') or never matched ('parcel_not_matched' and the other
--    holds) cannot take it.
--
-- The bots work before and after this is applied: before, the write is
-- refused by the old list, they leave the rows 'unknown' and say so in their
-- health row. Additive and re-runnable; no row is changed here. Rollback:
--   update public.foreclosure_results set outcome = 'unknown' where outcome = 'no_sale_recorded';
--   alter table public.foreclosure_results drop constraint if exists foreclosure_results_no_sale_check;
--   alter table public.foreclosure_results drop constraint if exists foreclosure_results_outcome_check;
--   alter table public.foreclosure_results add constraint foreclosure_results_outcome_check check (outcome in
--     ('pending', 'unknown', 'moved', 'sold_lender', 'sold_third_party', 'sold_buyer_unclear', 'ownership_changed'));

do $$
declare
  old record;
begin
  if to_regclass('public.foreclosure_results') is null then
    raise notice 'foreclosure_results is not here yet: apply 20261224000100 first, then run this again';
    return;
  end if;
  -- The list was written inline, so its name is the default one; any check
  -- that lists the outcomes is replaced, whatever it is called.
  for old in select conname from pg_constraint
    where conrelid = 'public.foreclosure_results'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%sold_buyer_unclear%'
  loop
    execute format('alter table public.foreclosure_results drop constraint %I', old.conname);
  end loop;
  alter table public.foreclosure_results add constraint foreclosure_results_outcome_check check (outcome in
    ('pending', 'unknown', 'moved', 'sold_lender', 'sold_third_party', 'sold_buyer_unclear', 'ownership_changed', 'no_sale_recorded'));

  alter table public.foreclosure_results drop constraint if exists foreclosure_results_no_sale_check;
  alter table public.foreclosure_results add constraint foreclosure_results_no_sale_check check (
    outcome <> 'no_sale_recorded' or (
      open = false and next_check_on is null and reason is not distinct from 'no_deed_found'
      and last_checked_on is not null and last_checked_on >= sale_date + 120
      and buyer is null and deed_date is null and recorded_on is null and evidence_ref is null));
end $$;
