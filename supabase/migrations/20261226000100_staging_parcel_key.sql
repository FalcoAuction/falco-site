-- The county parcel number as a house's ID.
--
-- One house is often staged several times (a newspaper notice, the trustee's
-- site, a deed). The site decided "same house" from the address alone, which
-- misses records whose addresses are written too differently. Many records
-- carry a county parcel number in raw_payload. parcel_key stores it in one
-- comparable form, "<county>|<PARCEL>", so the site reads a small indexed
-- column and never the payload.
--
-- 1. lead_parcel_key(county, payload): the one place that decides the key.
--    County as in the homeowner_requests_staging_county_norm index. Parcel
--    uppercased, letters and digits only, because sources space and
--    punctuate one number differently. Paths are tried in a fixed order and
--    the first usable one wins:
--      county's own parcel record  metro_parcel.parcel, padctn.parcel,
--        nashville_codes.Property_APN, hamilton_assessor.parcel,
--        hamilton_roll_valuation.parcel, rutherford_arcgis.parcel_id,
--        montgomery_gis.parcel_id, shelby_chain.parcel_id,
--        trustee_detail.parcel_id, value_estimate.parcel_id,
--        fl_parcel.parcel_id
--      state roll                  comptroller_parcel.parcelid, tpad.parcel_id
--      one-parcel county checks    code_case_parcel.parcel,
--        trustee_list_parcel.parcel (both only when status is "matched")
--      reviewed county record      preforeclosure_evidence.parcel,
--        appointment_county_evidence.parcel_id
--      the row's own document      parcel_id, parcel, extracted.parcel
--      as reported to 311          memphis_311.PARCEL_ID
--    Not trusted, on purpose:
--      - anything found by an owner's NAME (padctn_owner_match,
--        assessor_owner_match, owner_match, fl_parcel matched by owner name,
--        comptroller_parcel by owner or debtor name, which is every
--        comptroller record that carries parcel_count or parcels). Those say
--        a person owns some parcel, not that this record is about it.
--      - cre_review.parcel: copied from the paths above, with an owner-name
--        match as its last resort.
--      - a check that held several candidates (candidate_parcels).
--      - tenant personal-property accounts ("PER-..."), values that are not
--        text or a number, and anything under 6 or over 40 characters or
--        with no digit.
--    Honest limits. Two spellings of one parcel can still differ (leading
--    zeros, map/group/parcel order, a county prefix the state roll adds), and
--    two records of one house can take their key from different sources. A
--    miss costs nothing: the site falls back to the address, as before.
--    Two known spellings are folded: the roll year the state roll appends
--    ("057 055K E 00100 000 2026") and Shelby's fourteen-character Register
--    form. A Shelby number that is only the ward and block is not a parcel.
-- 2. homeowner_requests_staging.parcel_key: nullable, no default, so adding
--    it rewrites nothing. Partial index on the rows that have one.
-- 3. A BEFORE trigger keeps it current when a bot writes raw_payload or
--    county. A failure inside it leaves the key empty and lets the write go.
-- 4. backfill_parcel_keys(after, batch): fills one small batch by id and
--    returns where it stopped. Nothing here updates existing rows; walk the
--    table with it at a quiet hour:
--      select * from public.backfill_parcel_keys(null, 200);
--      select * from public.backfill_parcel_keys('<last_id>', 200);  -- until examined = 0
--    Each row it sets gets a new row version and new index entries (not a
--    new payload copy), so watch free space on the first pass.
--
-- homeowner_requests (live) is left alone: a promoted lead keeps its staged
-- row under the same pipeline_lead_key, and the site finds the live copy
-- through that key.
--
-- Additive and re-runnable. Rollback:
--   drop trigger if exists staging_parcel_key on public.homeowner_requests_staging;
--   drop function if exists public.set_staging_parcel_key();
--   drop function if exists public.backfill_parcel_keys(uuid, integer);
--   drop index if exists public.homeowner_requests_staging_parcel_key;
--   alter table public.homeowner_requests_staging drop column if exists parcel_key;
--   drop function if exists public.lead_parcel_key(text, jsonb);

create or replace function public.lead_parcel_key(county text, payload jsonb) returns text
language sql immutable parallel safe set search_path = public, pg_temp as $$
  select c.county || '|' || k.key
  from (select btrim(lower(regexp_replace(btrim(coalesce(county, '')), '\s+county$', '', 'i'))) as county) c
  cross join lateral (
    select f.key
    from (values
      (1,  payload #> '{metro_parcel,parcel}', true),
      (2,  payload #> '{padctn,parcel}', true),
      (3,  payload #> '{nashville_codes,Property_APN}', true),
      (4,  payload #> '{hamilton_assessor,parcel}', true),
      (5,  payload #> '{hamilton_roll_valuation,parcel}', true),
      (6,  payload #> '{rutherford_arcgis,parcel_id}', true),
      (7,  payload #> '{montgomery_gis,parcel_id}', true),
      (8,  payload #> '{shelby_chain,parcel_id}', true),
      (9,  payload #> '{trustee_detail,parcel_id}', true),
      (10, payload #> '{value_estimate,parcel_id}', true),
      (11, payload #> '{fl_parcel,parcel_id}', coalesce(payload #>> '{fl_parcel,match}', '') <> 'owner_name'),
      (12, payload #> '{comptroller_parcel,parcelid}',
           coalesce(payload #>> '{comptroller_parcel,method}', '') not in ('owner_name', 'debtor_name')
           and not coalesce(payload -> 'comptroller_parcel' ?| array['parcel_count', 'parcels'], false)),
      (13, payload #> '{tpad,parcel_id}', true),
      (14, payload #> '{code_case_parcel,parcel}',
           payload #>> '{code_case_parcel,status}' = 'matched' and not coalesce(payload -> 'code_case_parcel' ? 'candidate_parcels', false)),
      (15, payload #> '{trustee_list_parcel,parcel}',
           payload #>> '{trustee_list_parcel,status}' = 'matched' and not coalesce(payload -> 'trustee_list_parcel' ? 'candidate_parcels', false)),
      (16, payload #> '{preforeclosure_evidence,parcel}', true),
      (17, payload #> '{appointment_county_evidence,parcel_id}', true),
      (18, payload -> 'parcel_id', true),
      (19, payload -> 'parcel', true),
      (20, payload #> '{extracted,parcel}', true),
      (21, payload #> '{memphis_311,PARCEL_ID}', true)
    ) v(ord, val, trusted)
    -- Text as printed, uppercased, without the state roll's trailing year.
    cross join lateral (select case when jsonb_typeof(v.val) in ('string', 'number')
      then regexp_replace(upper(btrim(v.val #>> '{}')), '([0-9]{5}[ A-Z][0-9]{3}) +20[0-9]{2}$', '\1') end as printed) p
    cross join lateral (select regexp_replace(p.printed, '[^A-Z0-9]', '', 'g') as plain) s
    -- Shelby's Register prints a fourteen-character form of the Trustee's shorter number.
    cross join lateral (select case when c.county = 'shelby' and length(s.plain) = 14
      then substr(s.plain, 1, 6) || ltrim(substr(s.plain, 7, 2), '0') || substr(s.plain, 9, 5)
        || case when substr(s.plain, 14, 1) = '0' then '' else substr(s.plain, 14, 1) end
      else s.plain end as key) f
    where v.trusted and c.county <> ''
      and p.printed not like 'PER-%'
      and length(f.key) between 6 and 40 and f.key ~ '[0-9]' and f.key !~ '^0+$'
      and (c.county <> 'shelby' or f.key ~ '^[A-Z0-9]{6}[A-Z]{0,2}[0-9]{5}[A-Z0-9]?$')
    order by v.ord
    limit 1
  ) k
$$;
revoke all on function public.lead_parcel_key(text, jsonb) from public, anon, authenticated;
grant execute on function public.lead_parcel_key(text, jsonb) to service_role;

alter table public.homeowner_requests_staging add column if not exists parcel_key text;
-- Empty until the backfill runs, so this build only reads the table's own rows once.
create index if not exists homeowner_requests_staging_parcel_key
  on public.homeowner_requests_staging (parcel_key) where parcel_key is not null;

-- Whatever goes wrong in here, the bot's write must still go through.
create or replace function public.set_staging_parcel_key() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  begin
    new.parcel_key := public.lead_parcel_key(new.county, new.raw_payload);
  exception when others then
    new.parcel_key := null;
  end;
  return new;
end $$;
revoke all on function public.set_staging_parcel_key() from public, anon, authenticated;

drop trigger if exists staging_parcel_key on public.homeowner_requests_staging;
create trigger staging_parcel_key before insert or update of raw_payload, county on public.homeowner_requests_staging
for each row execute function public.set_staging_parcel_key();

-- One keyset batch by id. Rows whose key is already right are not rewritten.
create or replace function public.backfill_parcel_keys(p_after uuid default null, p_batch integer default 200)
returns table (last_id uuid, examined integer, keys_set integer)
language plpgsql set search_path = public, pg_temp as $$
declare
  v_ids uuid[];
  v_set integer := 0;
begin
  select array_agg(b.id order by b.id) into v_ids
  from (select s.id from public.homeowner_requests_staging s
        where p_after is null or s.id > p_after
        order by s.id limit least(greatest(coalesce(p_batch, 200), 1), 1000)) b;
  if v_ids is null then
    return query select null::uuid, 0, 0;
    return;
  end if;
  update public.homeowner_requests_staging s set parcel_key = n.key
  from (select t.id, public.lead_parcel_key(t.county, t.raw_payload) as key
        from public.homeowner_requests_staging t where t.id = any(v_ids)) n
  where s.id = n.id and s.parcel_key is distinct from n.key;
  get diagnostics v_set = row_count;
  return query select v_ids[array_upper(v_ids, 1)], array_length(v_ids, 1), v_set;
end $$;
revoke all on function public.backfill_parcel_keys(uuid, integer) from public, anon, authenticated;
grant execute on function public.backfill_parcel_keys(uuid, integer) to service_role;
