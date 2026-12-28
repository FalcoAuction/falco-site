-- New leads first in the rotating scanners.
--
-- Five bots walk homeowner_requests_staging by id, a window a run, and take
-- about twelve runs to come back to a row. So that a lead staged today is not
-- left waiting for the walk to reach it, each run first asks for the rows
-- staged in the last 48 hours it has not been handed yet:
--
--   where staged_at >= :two_days_ago          order by staged_at, id limit 500
--   where staged_at = :t and id > :last_id    order by id            limit 500
--
-- No index in these migrations covers staged_at, so without this one each of
-- those is a read of the whole table. About 60,000 rows of a timestamp and a
-- uuid: roughly 3 MB. The bots do not ask these questions until the
-- repository variable FALCO_NEW_LEAD_LANE is set to 1, which is done after
-- this has been applied.
--
-- Additive and re-runnable. Rollback (set FALCO_NEW_LEAD_LANE back to 0 first):
--   drop index if exists public.homeowner_requests_staging_staged_at_id;

create index if not exists homeowner_requests_staging_staged_at_id
  on public.homeowner_requests_staging (staged_at, id);
