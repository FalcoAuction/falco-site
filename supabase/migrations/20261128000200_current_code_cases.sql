-- Severity describes the structure; current event evidence controls eligibility.
create or replace function public.code_case_current(s public.homeowner_requests_staging)
returns boolean language plpgsql stable set search_path = public, pg_temp as $$
declare r jsonb; stamp date; event_day date;
begin
  if s.bot_source not in ('memphis_codes','chattanooga_codes','knoxville_poh','johnson_city_bdsr','mtn_cities_codes') then return true; end if;
  if s.staging_status = 'rejected' or s.raw_payload->'pilot_review'->>'route' in ('research_hold','removed') then return false; end if;
  r := case s.bot_source
    when 'memphis_codes' then s.raw_payload->'memphis_codes_review'
    when 'chattanooga_codes' then s.phone_metadata->'chattanooga_case_review'
    when 'knoxville_poh' then s.phone_metadata->'knoxville_hearing_review'
    when 'johnson_city_bdsr' then s.raw_payload->'johnson_city_bdsr'
    when 'mtn_cities_codes' then coalesce(s.phone_metadata->'mt_juliet_issue_review', s.raw_payload->'mt_juliet_issue_review') end;
  if coalesce(r->>'checked_on', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
  stamp := (r->>'checked_on')::date;
  if stamp is null or stamp > current_date or stamp < current_date - 3 then return false; end if;
  if s.bot_source = 'memphis_codes' then
    return coalesce(r->>'finding' = 'structural_request' and r->>'request_status' in ('Open','In Progress','Pending Litigation')
      and r->>'incident_number' = s.raw_payload->'memphis_311'->>'INCIDENT_NUMBER'
      and nullif(r->>'incident_number','') is not null
      and nullif(r->>'closed_at_ms','') is null and nullif(r->>'resolved_at_ms','') is null and nullif(r->>'resolution_code','') is null
      and r->>'source_url' like 'https://311.memphistn.gov/%', false);
  elsif s.bot_source = 'chattanooga_codes' then
    return coalesce(r->>'status' = 'active' and r->>'current_code_signal' = 'true'
      and (r->>'serious_active_count')::integer > 0
      and r->>'case_number' = s.raw_payload->'chattanooga_codes'->>'case_number'
      and nullif(r->>'case_number','') is not null
      and upper(split_part(r->>'property_address', ',', 1)) = upper(split_part(s.property_address, ',', 1))
      and r->>'source_url' = 'https://www.arcgis.com/sharing/rest/content/items/19f35e4e09c041718905088a1fc7a6bb/data', false);
  elsif s.bot_source = 'mtn_cities_codes' then
    return coalesce(r->>'finding' = 'reported_building_condition' and r->>'status' in ('Open','Acknowledged')
      and r->>'issue_id' = s.raw_payload->'issue'->>'id'
      and r->>'source_url' = 'https://seeclickfix.com/issues/' || (r->>'issue_id'), false);
  elsif s.bot_source = 'knoxville_poh' then
    event_day := (r->>'hearing_date')::date;
    return coalesce(event_day >= current_date and r->>'status' = 'agenda_outcome_unverified'
      and r->>'meeting_cancelled' = 'false'
      and r->>'case_number' = s.raw_payload->>'case_number' and r->>'parcel_id' = s.raw_payload->>'parcel_id'
      and lower(r->>'property_address') = lower(s.property_address)
      and r->>'source_url' ~ '^https://(www\.)?knoxvilletn\.gov/DocumentCenter/View/[0-9]+', false);
  else
    event_day := (r->>'meeting_on')::date;
    return coalesce(event_day >= current_date and r->>'stage' = 'hearing_listed'
      and nullif(r->>'case_number','') is not null
      and lower((r->>'address') || ', Johnson City, TN') = lower(s.property_address)
      and r->>'source_url' ~ '^https://johnsoncitytn\.civicweb\.net/document/[0-9]+/', false);
  end if;
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then return false;
end $$;

-- Preserve the deployed ranking function and all other agents' rules.
do $migration$
declare definition text := pg_get_functiondef('public.lead_quality_reasons(public.homeowner_requests_staging)'::regprocedure);
anchor text := '  SELECT array_remove(ARRAY[';
rule text := 'CASE WHEN NOT public.code_case_current(s) THEN ''code_case_not_current'' END,';
begin
  if strpos(definition, rule) = 0 then
    if array_length(string_to_array(definition, anchor), 1) <> 2 then raise exception 'Unexpected ranking function'; end if;
    execute replace(definition, anchor, anchor || chr(10) || '    ' || rule);
  end if;
end $migration$;

-- Also filter already-built snapshots, so a closed or stale case drops immediately.
do $migration$
declare definition text := pg_get_viewdef('public.crm_visible_opportunities'::regclass, true);
begin
  if strpos(definition, 'code_case_current') = 0 then
    execute 'create or replace view public.crm_visible_opportunities with (security_invoker=true) as select v.* from ('
      || rtrim(definition, E';\n ') || ') v where v.bot_source not in (''memphis_codes'',''chattanooga_codes'',''knoxville_poh'',''johnson_city_bdsr'',''mtn_cities_codes'') or exists (select 1 from public.homeowner_requests_staging s where s.id=v.staging_id and public.code_case_current(s))';
  end if;
end $migration$;
notify pgrst, 'reload schema';
