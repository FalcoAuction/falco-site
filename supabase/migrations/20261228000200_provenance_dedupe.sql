-- lead_field_provenance: stop it repeating itself.
--
-- The writers append one row per field on every run, so an unchanged fact is
-- stored again each day. Applying this file deletes nothing and rewrites
-- nothing. It adds one nullable column and five functions; rows only change
-- when an operator calls dedupe_provenance, or a writer calls record_lead_field.
--
-- "The same observation" means the same lead_id, field_name, value, source,
-- confidence and metadata (compared as its stored text). Only id and
-- fetched_at differ. A row that differs in any of those six is a different
-- observation and is never touched.
--
-- Which copy stays: the LATEST (highest fetched_at, then highest id). Every
-- reader sorts by fetched_at descending and shows it as the day the source
-- was last read, and lead_field_provenance_latest picks the newest row per
-- field, so keeping the newest copy leaves every read exactly as it is today.
-- The earliest time is not lost: it goes to first_seen_at on the kept row.
-- first_seen_at null means the row was only ever seen once, at fetched_at.
--
-- 1. first_seen_at: nullable, no default, so adding it rewrites nothing.
-- 2. lead_field_provenance_key(...): one uuid (an md5) for the six columns.
--    value can be 8,000 characters and metadata is jsonb, too wide for a
--    btree key, so the unique rule in 20261228000201 is on this hash.
-- 3. measure_provenance_duplicates(after, batch): read only. Counts surplus
--    copies for the next <batch> leads after <after>, found by index probes.
-- 4. dedupe_provenance(after, batch): the same slice, but deletes the surplus
--    copies and stamps first_seen_at on the kept one. Each call is its own
--    transaction, so it can be stopped and resumed, or started over from
--    null: a slice that is already clean deletes nothing.
--      select * from public.measure_provenance_duplicates(null, 200);
--      select * from public.measure_provenance_duplicates('<last_lead_id>', 200);  -- until leads = 0
--      select * from public.dedupe_provenance(null, 200);
--      select * from public.dedupe_provenance('<last_lead_id>', 200);              -- until leads = 0
--    A slice is whole leads, so one lead with a very long history makes a big
--    slice: watch "examined" and lower the batch if a call runs long.
--    Deleted rows become space the table reuses. The file on disk does not
--    shrink without a rewrite (VACUUM FULL), which this does not do.
--    Stamping first_seen_at writes one new row version per duplicated
--    observation, and space freed by a slice is only reusable after a vacuum,
--    so a walk run straight through can grow the file a little before it
--    stops growing. Run "vacuum public.lead_field_provenance;" (plain, not
--    FULL) every few slices, or leave time between slices for autovacuum.
-- 5. record_lead_field(...): what the writers call instead of a plain insert.
--    A repeat observation moves fetched_at on the existing row to now and
--    keeps the first time in first_seen_at; a new one is inserted. Works
--    before and after the unique rule, and never raises on a repeat.
--
-- The unique rule itself is NOT here: it would fail while duplicates exist.
-- It is 20261228000201_provenance_unique.sql, applied after the walk.
--
-- Additive and re-runnable. Rollback:
--   drop function if exists public.record_lead_field(uuid, text, text, text, double precision, jsonb);
--   drop function if exists public.dedupe_provenance(uuid, integer);
--   drop function if exists public.measure_provenance_duplicates(uuid, integer);
--   drop function if exists public.provenance_lead_slice(uuid, integer);
--   drop function if exists public.lead_field_provenance_key(uuid, text, text, text, double precision, jsonb);  -- after 20261228000201's index
--   alter table public.lead_field_provenance drop column if exists first_seen_at;
-- Rows deleted by dedupe_provenance are not restored by a rollback.

alter table public.lead_field_provenance add column if not exists first_seen_at timestamptz;
comment on column public.lead_field_provenance.first_seen_at is
  'When this exact observation was first recorded. Null: only seen once, at fetched_at. fetched_at is the last time it was seen.';

-- Declared immutable so an index can use it: for these argument types the
-- text forms it hashes do not depend on any setting.
create or replace function public.lead_field_provenance_key(
  p_lead_id uuid, p_field_name text, p_value text, p_source text, p_confidence double precision, p_metadata jsonb
) returns uuid
language sql immutable parallel safe set search_path = public, pg_temp as $$
  select md5(jsonb_build_array(p_lead_id, p_field_name, p_value, p_source, p_confidence, p_metadata::text)::text)::uuid
$$;
revoke all on function public.lead_field_provenance_key(uuid, text, text, text, double precision, jsonb) from public, anon, authenticated;
grant execute on function public.lead_field_provenance_key(uuid, text, text, text, double precision, jsonb) to service_role;

-- The next <batch> lead ids after <after>, one index probe each, so the cost
-- is the batch size and not the table size.
create or replace function public.provenance_lead_slice(p_after uuid default null, p_batch integer default 200)
returns uuid[]
language sql stable set search_path = public, pg_temp as $$
  with recursive walk as (
    (select p.lead_id, 1 as n from public.lead_field_provenance p
     where p_after is null or p.lead_id > p_after order by p.lead_id limit 1)
    union all
    select (select p.lead_id from public.lead_field_provenance p where p.lead_id > w.lead_id order by p.lead_id limit 1), w.n + 1
    from walk w
    where w.lead_id is not null and w.n < least(greatest(coalesce(p_batch, 200), 1), 1000)
  )
  select array_agg(w.lead_id order by w.lead_id) from walk w where w.lead_id is not null
$$;
revoke all on function public.provenance_lead_slice(uuid, integer) from public, anon, authenticated;
grant execute on function public.provenance_lead_slice(uuid, integer) to service_role;

create or replace function public.measure_provenance_duplicates(p_after uuid default null, p_batch integer default 200)
returns table (last_lead_id uuid, leads integer, examined integer, duplicate_groups integer, surplus_rows integer)
language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_leads uuid[] := public.provenance_lead_slice(p_after, p_batch);
begin
  if v_leads is null then
    return query select null::uuid, 0, 0, 0, 0;
    return;
  end if;
  return query
  select v_leads[array_upper(v_leads, 1)], array_length(v_leads, 1),
    coalesce(sum(g.n), 0)::integer, (count(*) filter (where g.n > 1))::integer, coalesce(sum(g.n - 1), 0)::integer
  from (select count(*) as n from public.lead_field_provenance p
        where p.lead_id = any(v_leads)
        group by p.lead_id, p.field_name, p.value, p.source, p.confidence, p.metadata::text) g;
end $$;
revoke all on function public.measure_provenance_duplicates(uuid, integer) from public, anon, authenticated;
grant execute on function public.measure_provenance_duplicates(uuid, integer) to service_role;

-- One slice of leads. Keeps the newest copy of each observation, moves the
-- earliest time onto it, deletes the rest. Nothing outside the slice is read.
create or replace function public.dedupe_provenance(p_after uuid default null, p_batch integer default 200)
returns table (last_lead_id uuid, leads integer, examined integer, deleted integer, first_seen_set integer)
language plpgsql set search_path = public, pg_temp as $$
declare
  v_leads uuid[] := public.provenance_lead_slice(p_after, p_batch);
  v_examined integer := 0;
  v_deleted integer := 0;
  v_stamped integer := 0;
begin
  if v_leads is null then
    return query select null::uuid, 0, 0, 0, 0;
    return;
  end if;
  with ranked as (
    select p.id,
      row_number() over (w order by p.fetched_at desc, p.id desc) as rn,
      count(*) over w as n,
      min(coalesce(p.first_seen_at, p.fetched_at)) over w as first_seen
    from public.lead_field_provenance p
    where p.lead_id = any(v_leads)
    window w as (partition by p.lead_id, p.field_name, p.value, p.source, p.confidence, p.metadata::text)
  ), stamped as (
    update public.lead_field_provenance k set first_seen_at = r.first_seen
    from ranked r
    where k.id = r.id and r.rn = 1 and r.n > 1
      and r.first_seen < k.fetched_at and k.first_seen_at is distinct from r.first_seen
    returning 1
  ), gone as (
    delete from public.lead_field_provenance d using ranked r
    where d.id = r.id and r.rn > 1
    returning 1
  )
  select (select count(*) from ranked), (select count(*) from gone), (select count(*) from stamped)
  into v_examined, v_deleted, v_stamped;
  return query select v_leads[array_upper(v_leads, 1)], array_length(v_leads, 1), v_examined, v_deleted, v_stamped;
end $$;
revoke all on function public.dedupe_provenance(uuid, integer) from public, anon, authenticated;
grant execute on function public.dedupe_provenance(uuid, integer) to service_role;

-- The writers' entry point. Returns 'new' or 'seen'. The lookup compares the
-- columns themselves, so it is right with or without the unique rule; the
-- rule only settles two writers racing on the same new observation.
create or replace function public.record_lead_field(
  p_lead_id uuid, p_field_name text, p_value text, p_source text,
  p_confidence double precision default 1.0, p_metadata jsonb default null
) returns text
language plpgsql set search_path = public, pg_temp as $$
declare
  v_id bigint;
begin
  for attempt in 1..2 loop
    select p.id into v_id
    from public.lead_field_provenance p
    where p.lead_id = p_lead_id and p.field_name = p_field_name and p.source = p_source
      and p.value is not distinct from p_value
      and p.confidence is not distinct from p_confidence
      and p.metadata::text is not distinct from p_metadata::text
    order by p.fetched_at desc, p.id desc
    limit 1;
    if v_id is not null then
      update public.lead_field_provenance
      set first_seen_at = coalesce(first_seen_at, fetched_at), fetched_at = now()
      where id = v_id;
      return 'seen';
    end if;
    begin
      insert into public.lead_field_provenance (lead_id, field_name, value, source, confidence, metadata)
      values (p_lead_id, p_field_name, p_value, p_source, p_confidence, p_metadata);
      return 'new';
    exception when unique_violation then
      null;  -- another writer recorded it first; the next pass finds that row
    end;
  end loop;
  return 'seen';
end $$;
revoke all on function public.record_lead_field(uuid, text, text, text, double precision, jsonb) from public, anon, authenticated;
grant execute on function public.record_lead_field(uuid, text, text, text, double precision, jsonb) to service_role;
