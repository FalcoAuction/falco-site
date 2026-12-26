-- READ-ONLY. Measures what migration 20261227000100 (parcel_canonical) would
-- change, before or after it is applied. It calls no function of ours, writes
-- nothing, and runs inside a read-only transaction:
--   begin transaction read only;  <this statement>;  rollback;
--
-- Bounded: it never walks the table. It reads the small partial index on
-- parcel_key for the keys the new rules would respell (at most 2,000 keys),
-- then fetches only the rows holding those keys or the keys they would move
-- to, by exact key. raw_payload is read only for Dickson rows keyed from
-- their own document. Check the plan first if in doubt (explain, without
-- analyze, costs nothing).
--
-- The two rules are repeated here by hand because the function may not exist
-- yet; tests/parcel-key-sql.cjs checks they agree with the migration.
-- Not measured: a Dickson row whose printed parcel was too short to be a key
-- before (under six characters) and gains one now.
--
-- One row comes back:
--   keys_that_change        distinct stored keys the new rules respell
--   hit_limit               true if there were more than the 2,000 examined
--   rows_to_rewrite         rows holding those keys (what the backfill rewrites for these rules)
--   distinct_keys_before    keys among every row involved, today
--   distinct_keys_after     keys among the same rows afterwards
--   keys_that_merge         new keys that join two or more of today's keys
--   largest_merged_rows     most rows under one merged key
--   different_house_numbers merged or moved groups whose addresses start with
--                           different house numbers: read every one, each is
--                           either a wrong rule or a wrong parcel on a record
--   suspect_groups          up to 50 of those groups
with changed as materialized (
  select k.old_key
  from (
    select distinct s.parcel_key as old_key
    from public.homeowner_requests_staging s
    where s.parcel_key is not null
      and (s.parcel_key ~ '^davidson[|][0-9]{6}[A-Z][0-9]{5}$'
        or (s.parcel_key like 'dickson|%' and s.parcel_key not like 'dickson|022%'))
  ) k
  order by k.old_key
  limit 2001
),
examined as materialized (select old_key from changed order by old_key limit 2000),
moved as materialized (
  select r.id, r.old_key, r.new_key, r.property_address
  from (
    select s.id, s.parcel_key as old_key, s.property_address,
      case when s.parcel_key like 'davidson|%' then s.parcel_key || 'CO'
      else (
        select 'dickson|022' || lpad(m[1], 3, '0') || coalesce(m[2], '') || lpad(m[3], 3, '0') || m[4] || coalesce(m[5], '000')
        from unnest(array[s.raw_payload ->> 'parcel_id', s.raw_payload ->> 'parcel', s.raw_payload #>> '{extracted,parcel}']) with ordinality d(printed, ord)
        cross join lateral (select regexp_replace(upper(btrim(d.printed)), '\s+', ' ', 'g') as printed) t
        cross join lateral regexp_match(t.printed, '^(0|[1-9][0-9]{0,2})-(?:([A-Z]{2})-)?(0|[1-9][0-9]{0,2})[.]([0-9]{2})(?: ([0-9]{3}))?$') m
        -- Only the document value the stored key was really taken from.
        where 'dickson|' || regexp_replace(t.printed, '[^A-Z0-9]', '', 'g') = s.parcel_key
        order by d.ord limit 1
      ) end as new_key
    from examined e
    join public.homeowner_requests_staging s on s.parcel_key = e.old_key
  ) r
  where r.new_key is not null
),
stay as materialized (
  select s.id, s.parcel_key as key, s.property_address
  from (select distinct new_key from moved) n
  join public.homeowner_requests_staging s on s.parcel_key = n.new_key
),
members as (
  select id, new_key as key, old_key, property_address from moved
  union all
  select id, key, key, property_address from stay
),
grouped as (
  select m.key, count(*)::int as n_rows, count(distinct m.old_key)::int as old_keys,
    count(distinct h.house)::int as houses, array_agg(distinct h.house) filter (where h.house is not null) as house_numbers
  from members m
  cross join lateral (select substring(btrim(m.property_address) from '^[0-9]+') as house) h
  group by m.key
)
select
  (select count(*)::int from examined) as keys_that_change,
  (select count(*) > 2000 from changed) as hit_limit,
  (select count(*)::int from moved) as rows_to_rewrite,
  (select count(distinct old_key)::int from members) as distinct_keys_before,
  (select count(*)::int from grouped) as distinct_keys_after,
  (select count(*)::int from grouped where old_keys > 1) as keys_that_merge,
  (select coalesce(max(n_rows), 0) from grouped where old_keys > 1) as largest_merged_rows,
  (select count(*)::int from grouped where houses > 1) as different_house_numbers,
  (select coalesce(jsonb_agg(jsonb_build_object('key', g.key, 'rows', g.n_rows, 'house_numbers', g.house_numbers)), '[]'::jsonb)
   from (select * from grouped where houses > 1 order by n_rows desc, key limit 50) g) as suspect_groups
