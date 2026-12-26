-- One spelling per parcel, county by county.
--
-- lead_parcel_key picked the first trusted source and kept its letters and
-- digits. Counties and sources print one parcel in different forms, so two
-- records of one house could hold two keys and miss each other. This adds a
-- step after the source is chosen: parcel_canonical(county, printed) maps
-- every known spelling of a parcel to one string. A county or shape it does
-- not know comes back exactly as before (letters and digits only).
--
-- A rule is here only when the bots' code or the county's own data shows the
-- mapping is one to one. Two parcels must never share a key.
--
-- 1. parcel_canonical(county, printed). Rules, each with its source
--    (paths are in the bots repo, falco-distress-bots):
--    davidson  Metro's parcel layer, Codes and the tax sale lists print a
--              lettered (condo or group) parcel with a closing "CO":
--              six digits, a letter, five digits, "CO". The assessor portal
--              reader stops at the two decimals and so drops the "CO"
--              (src/bots/davidson_assessor_bot.py PARCEL_RE), and notices
--              often leave it off. Twelve characters in that shape get "CO".
--              One to one because every lettered parcel on Metro's layer
--              ends in "CO": counted on the public layer 2026-12-26
--              (maps.nashville.gov Cadastral/Parcels layer 0, STANPAR),
--              288,374 parcels = 153,983 of eleven digits + 134,389 of the
--              lettered "CO" shape + 1 with no number + 1 lettered parcel
--              with another two-character ending, which has no "CO" twin.
--              src/bots/_davidson_tax_sale.py (module note and _PARCEL_RE)
--              reads the same two shapes. Eleven-digit parcels never take it.
--    dickson   The newspaper prints "55-KE-1.00" or "82-53.00", with " 001"
--              after it for a special interest; the state roll prints
--              "022 055K E 00100 000". src/bots/comptroller_parcels_bot.py
--              dickson_tax_index turns the roll form into the printed one.
--              This is that conversion backwards, for the two shapes where
--              it has one answer: no letters (no map letter, no group) and
--              two letters (map letter then group). No ending means special
--              interest 000, because the index prints every other one.
--    shelby    The Register's fourteen-character form, as before
--              (src/bots/_value_guard.py parcel_forms,
--              src/bots/_preforeclosure_review.py shelby_parcel).
--    any       The roll year the state roll appends, as before
--              (src/bots/_value_guard.py parcel_forms,
--              src/bots/_pilot_review.py property_key).
--    Left alone on purpose (still letters and digits only):
--      - Dickson with one letter ("55-K-1.00": map letter or group, the
--        index cannot tell), split sheets ("11B/111G-A-21.00"), and a
--        leading zero the newspaper form never prints.
--      - Wilson's "128A-B-21.00": wilson_tax_hit only accepts it after
--        checking the roll holds exactly one interest for that lot, which a
--        pure function cannot check.
--      - The state roll against a county's own form everywhere else (TPAD's
--        "055K E 001.00", Rutherford's and Montgomery's own layers). The
--        bots compare those by "one ends with the other"
--        (src/bots/_pretrace_check.py parcels_agree), which is a review
--        aid, not a one-to-one rule. Hardeman, Madison and Henry notices
--        are already staged in roll form by their bots.
--      - Hamilton: the assessor file, the tax file and the Herald reader all
--        build MAP-GROUP-PARCEL (src/bots/hamilton_assessor_bot.py
--        _norm_parcel, src/bots/_hamilton_herald_assessor.py control), so
--        they already agree. ".01" and a unit ending are different parcels.
--      - Zero padding in any county: nothing in the code shows that a padded
--        and an unpadded number name the same parcel.
-- 2. lead_parcel_key: same sources, same order, same refusals as
--    20261226000700. Only the spelling step changed.
-- 3. Existing rows. Nothing here rewrites the table. backfill_parcel_keys
--    (20261226000100, unchanged) calls lead_parcel_key and rewrites a row
--    only when its key changes, so walk it again at a quiet hour:
--      select * from public.backfill_parcel_keys(null, 200);
--      select * from public.backfill_parcel_keys('<last_id>', 200);  -- until examined = 0
--    How many rows that rewrites depends on live data. Measure first with
--    tests/parcel-canonical-measure.sql (read-only, works before this
--    migration is applied).
--
-- Additive and re-runnable. Rollback: re-apply lead_parcel_key from
-- 20261226000700, walk backfill_parcel_keys again, then
--   drop function if exists public.parcel_canonical(text, text);

create or replace function public.parcel_canonical(county text, printed text) returns text
language sql immutable parallel safe set search_path = public, pg_temp as $$
  select coalesce(
    -- Davidson: a lettered parcel always closes with "CO" on the county's own layer.
    case when c.county = 'davidson' and s.plain ~ '^[0-9]{6}[A-Z][0-9]{5}$' then s.plain || 'CO' end,
    -- Dickson: the newspaper form, rebuilt as the state roll prints it.
    case when c.county = 'dickson' then (
      select '022' || lpad(m[1], 3, '0') || coalesce(m[2], '') || lpad(m[3], 3, '0') || m[4] || coalesce(m[5], '000')
      from regexp_match(t.printed, '^(0|[1-9][0-9]{0,2})-(?:([A-Z]{2})-)?(0|[1-9][0-9]{0,2})[.]([0-9]{2})(?: ([0-9]{3}))?$') m) end,
    -- Shelby's Register prints a fourteen-character form of the Trustee's shorter number.
    case when c.county = 'shelby' and length(s.plain) = 14
      then substr(s.plain, 1, 6) || ltrim(substr(s.plain, 7, 2), '0') || substr(s.plain, 9, 5)
        || case when substr(s.plain, 14, 1) = '0' then '' else substr(s.plain, 14, 1) end end,
    s.plain)
  from (select btrim(lower(regexp_replace(btrim(coalesce(county, '')), '\s+county$', '', 'i'))) as county) c
  -- Text as printed, uppercased, without the state roll's trailing year.
  cross join lateral (select regexp_replace(
    regexp_replace(upper(btrim(printed)), '([0-9]{5}[ A-Z][0-9]{3}) +20[0-9]{2}$', '\1'), '\s+', ' ', 'g') as printed) t
  cross join lateral (select regexp_replace(t.printed, '[^A-Z0-9]', '', 'g') as plain) s
$$;
revoke all on function public.parcel_canonical(text, text) from public, anon, authenticated;
grant execute on function public.parcel_canonical(text, text) to service_role;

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
    cross join lateral (select case when jsonb_typeof(v.val) in ('string', 'number')
      then upper(btrim(v.val #>> '{}')) end as printed) p
    -- The county's one spelling of what this source printed.
    cross join lateral (select case when p.printed is not null
      then public.parcel_canonical(c.county, p.printed) end as key) f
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
