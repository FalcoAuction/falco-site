-- lead_field_provenance: repeats that differ only by a per-run detail.
--
-- 20261228000200 removed exact repeats: the same lead, field, value, source,
-- confidence and metadata. Two writers put something that changes on every
-- run into metadata, so their repeats were never exact and are still there:
--
--   mortgage_balance from an amortized:* source   metadata.years_elapsed, the
--                                                 time since the loan, which
--                                                 moves daily while the
--                                                 balance (the value) does not
--   phone_line_type from twilio_lookup_v2         metadata.validated_at, the
--                                                 time of the lookup
--
-- The writers no longer store either key (bots: mortgage_amortizer_bot,
-- auto_promoter_bot), so no new repeat of this kind is written. This file is
-- for the ones already stored. Applying it deletes nothing and rewrites
-- nothing: it adds three functions, and rows only change when an operator
-- calls dedupe_provenance_volatile.
--
-- "The same observation" here: the same lead_id, field_name, value, source
-- and confidence, and the same metadata once that one key is set aside. Only
-- the two families above are ever read or touched; every other row, and
-- every other source, is outside the walk. A balance that moved is another
-- value, so it is another observation and stays. Decision engine rows are
-- deliberately not included: their repeats differ by the reasoning text,
-- which is a record of its own and is kept.
--
-- Which copy stays: the LATEST (highest fetched_at, then highest id), exactly
-- as 20261228000200 does, and for the same reason: every reader sorts by
-- fetched_at descending, so the newest row per field and the last-read time
-- of every value and source are unchanged. The earliest time goes to
-- first_seen_at on the kept row. The kept row's metadata is left as stored.
--
-- 1. provenance_stable_metadata(field, source, metadata): metadata without
--    the per-run key, for the two families; unchanged for everything else.
-- 2. measure_provenance_volatile(after, batch): read only. Counts surplus
--    copies for the next <batch> leads after <after>.
-- 3. dedupe_provenance_volatile(after, batch): the same slice, but deletes
--    the surplus copies and stamps first_seen_at on the kept one. Each call
--    is its own transaction, so it can be stopped and resumed, or started
--    over from null: a slice that is already clean deletes nothing.
--      select * from public.measure_provenance_volatile(null, 200);
--      select * from public.measure_provenance_volatile('<last_lead_id>', 200);  -- until leads = 0
--      select * from public.dedupe_provenance_volatile(null, 200);
--      select * from public.dedupe_provenance_volatile('<last_lead_id>', 200);   -- until leads = 0
--    The slices are the same whole-lead slices as 20261228000200
--    (provenance_lead_slice), so the same advice holds: watch "examined",
--    lower the batch if a call runs long, and run a plain
--    "vacuum public.lead_field_provenance;" every few slices.
--
-- Needs 20261228000200 (first_seen_at and provenance_lead_slice). Works with
-- or without the unique rule of 20261228000201: nothing here changes a
-- column that rule covers, it only deletes rows and stamps first_seen_at.
--
-- Additive and re-runnable. Rollback:
--   drop function if exists public.dedupe_provenance_volatile(uuid, integer);
--   drop function if exists public.measure_provenance_volatile(uuid, integer);
--   drop function if exists public.provenance_stable_metadata(text, text, jsonb);
-- Rows deleted by dedupe_provenance_volatile are not restored by a rollback.

create or replace function public.provenance_stable_metadata(p_field_name text, p_source text, p_metadata jsonb)
returns jsonb
language sql immutable parallel safe set search_path = public, pg_temp as $$
  select case
    when p_metadata is null or jsonb_typeof(p_metadata) <> 'object' then p_metadata
    when p_field_name = 'mortgage_balance' and p_source like 'amortized:%' then p_metadata - 'years_elapsed'
    when p_field_name = 'phone_line_type' and p_source = 'twilio_lookup_v2' then p_metadata - 'validated_at'
    else p_metadata
  end
$$;
revoke all on function public.provenance_stable_metadata(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.provenance_stable_metadata(text, text, jsonb) to service_role;

create or replace function public.measure_provenance_volatile(p_after uuid default null, p_batch integer default 200)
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
          and ((p.field_name = 'mortgage_balance' and p.source like 'amortized:%')
            or (p.field_name = 'phone_line_type' and p.source = 'twilio_lookup_v2'))
        group by p.lead_id, p.field_name, p.value, p.source, p.confidence,
          public.provenance_stable_metadata(p.field_name, p.source, p.metadata)::text) g;
end $$;
revoke all on function public.measure_provenance_volatile(uuid, integer) from public, anon, authenticated;
grant execute on function public.measure_provenance_volatile(uuid, integer) to service_role;

-- One slice of leads. Keeps the newest copy of each observation, moves the
-- earliest time onto it, deletes the rest. Nothing outside the slice, and
-- nothing outside the two families, is read.
create or replace function public.dedupe_provenance_volatile(p_after uuid default null, p_batch integer default 200)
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
      and ((p.field_name = 'mortgage_balance' and p.source like 'amortized:%')
        or (p.field_name = 'phone_line_type' and p.source = 'twilio_lookup_v2'))
    window w as (partition by p.lead_id, p.field_name, p.value, p.source, p.confidence,
      public.provenance_stable_metadata(p.field_name, p.source, p.metadata)::text)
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
revoke all on function public.dedupe_provenance_volatile(uuid, integer) from public, anon, authenticated;
grant execute on function public.dedupe_provenance_volatile(uuid, integer) to service_role;
