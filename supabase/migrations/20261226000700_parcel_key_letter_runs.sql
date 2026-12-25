-- A parcel key never holds four letters in a row.
--
-- Some legal notices print words straight after the map and parcel number,
-- and the reader kept them, so unrelated records shared one made-up key. On
-- 2026-12-25 every real key in staging had at most three letters together;
-- the 14 keys with five or more were all notice wording (36 rows).
--
-- 1. lead_parcel_key: same function as 20261226000100 with one more rule. A
--    value that fails it is passed over and the next source is tried.
-- 2. The rows holding such a key are keyed again (a few dozen, found through
--    the partial parcel index). Nothing else is rewritten.
--
-- Re-runnable. Rollback: re-apply the function from 20261226000100.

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
      -- Four letters in a row is notice wording caught after the number, not a parcel.
      and f.key !~ '[A-Z]{4}'
      and (c.county <> 'shelby' or f.key ~ '^[A-Z0-9]{6}[A-Z]{0,2}[0-9]{5}[A-Z0-9]?$')
    order by v.ord
    limit 1
  ) k
$$;

update public.homeowner_requests_staging s
set parcel_key = public.lead_parcel_key(s.county, s.raw_payload)
where s.parcel_key is not null and s.parcel_key ~ '[|].*[A-Z]{4}';
