-- Announced in falco-workspace/STATUS.md before authoring. NOT applied here.
-- Existing outside_focus treats non-FL rows as TN. Add an explicit CO hold;
-- preserve every existing ranking reason, severity rule and score unchanged.
-- The evidence checks below mirror bots/_pilot_review.first_trace_gaps.
-- The pre-foreclosure lane additionally requires a current advertised sale,
-- as TN's appointment/sale cards do. Original NED dates never satisfy it.
-- Payoff and seller intent are not required earlier than TN; paid trace still
-- needs its separate current final check.
begin;
create or replace function public.co_first_trace_review_ready(s public.homeowner_requests_staging)
returns boolean language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare r jsonb := s.raw_payload->'pilot_review'; e jsonb; a jsonb; d jsonb; v jsonb; av jsonb;
  county_name text := lower(regexp_replace(btrim(coalesce(s.county,'')), '\s+county$', '', 'i'));
  today date := (current_timestamp at time zone 'America/Chicago')::date;
begin
  -- A manual review cannot silently move an unrelated source into Colorado.
  if s.raw_payload->>'state' is distinct from 'CO'
     or s.raw_payload->'co_public_report' is distinct from 'true'::jsonb
     or not coalesce((s.bot_source='co_arapahoe_ned' and county_name='arapahoe')
                 or (s.bot_source='co_jefferson_ned' and county_name='jefferson'), false)
     or r->>'version' is distinct from 'pilot-review-1'
     or r->>'state' is distinct from 'CO'
     or r->>'county' is distinct from county_name
     or r->>'lane' is distinct from 'pre_foreclosure'
     or not coalesce(r->>'owner_group_key' like 'co|' || county_name || '|%',false)
     or not coalesce(r->>'property_key' like 'co|' || county_name || '|%',false)
     or r->'manual' is distinct from 'true'::jsonb
     or r->>'route' is distinct from 'first_trace_review' then return false; end if;
  e := r->'event'; a := r->'asset'; d := r->'decider'; v := r->'economics'; av := r->'availability';
  if nullif(btrim(e->>'what'),'') is null or jsonb_typeof(e->'source') is distinct from 'object'
     or nullif(btrim(e->'source'->>'label'),'') is null
     or not coalesce(e->>'status' in ('active','postponed'), false)
     or nullif(e->>'checked_on','') is null or (e->>'checked_on')::date > today
     or (e->>'checked_on')::date < today - 4
     or nullif(btrim(a->>'description'),'') is null
     or (nullif(btrim(a->>'parcel'),'') is null and nullif(btrim(a->>'address'),'') is null)
     or nullif(btrim(a->>'tie'),'') is null
     or nullif(btrim(d->>'name'),'') is null or nullif(btrim(d->>'role'),'') is null
     or nullif(btrim(d->>'basis'),'') is null
     or d->'verified' is distinct from 'true'::jsonb
     or jsonb_typeof(d->'source') is distinct from 'object'
     or nullif(btrim(d->'source'->>'label'),'') is null
     or jsonb_typeof(v->'value') is distinct from 'number'
     or not coalesce((v->>'value')::numeric > 0,false)
     or nullif(btrim(v->>'value_basis'),'') is null
     or jsonb_typeof(v->'value_source') is distinct from 'object'
     or nullif(btrim(v->'value_source'->>'label'),'') is null
     or nullif(v->>'deadline','') is null or (v->>'deadline')::date < today
     or nullif(btrim(v->>'deadline_kind'),'') is null
     or av->'conflicts' is distinct from '[]'::jsonb
     or nullif(btrim(av->>'evidence'),'') is null
     or nullif(btrim(av->>'first_call_question'),'') is null then return false; end if;
  return true;
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return false;
end $$;
-- CRM server uses supabaseAdmin (service_role). These grants match existing
-- mackie_notice_hold/nashville_code_disposition helpers and the service-only
-- security-invoker crm_visible_opportunities view. No authenticated API grant.
revoke all on function public.co_first_trace_review_ready(public.homeowner_requests_staging) from public,anon,authenticated;
grant execute on function public.co_first_trace_review_ready(public.homeowner_requests_staging) to service_role;

-- Transaction-local regression checks use synthetic row values, never writes.
-- A deployment must fail if an early NED or an unknown deadline is released.
do $checks$
declare s public.homeowner_requests_staging; base jsonb; changed jsonb;
  today text := to_char(current_timestamp at time zone 'America/Chicago','YYYY-MM-DD');
begin
  base := jsonb_build_object('state','CO','co_public_report',true,'original_sale_date',today,
    'pilot_review',jsonb_build_object('version','pilot-review-1','manual',true,'route','first_trace_review',
      'state','CO','county','jefferson','lane','pre_foreclosure','owner_group_key','co|jefferson|P:OWNER E','property_key','co|jefferson|a:1 EXAMPLE ST',
      'event',jsonb_build_object('what','Current trustee sale confirmation','status','active','checked_on',today,'source',jsonb_build_object('label','Current trustee calendar')),
      'asset',jsonb_build_object('description','Home','address','1 Example St','tie','NED legal and assessor parcel matched'),
      'decider',jsonb_build_object('name','Example Owner','role','owner of record','basis','Independent county record','verified',true,'source',jsonb_build_object('label','County assessor')),
      'economics',jsonb_build_object('value',250000,'value_basis','County actual value','value_source',jsonb_build_object('label','County roll'),'deadline',today,'deadline_kind','verified trustee sale','unknowns',jsonb_build_array('payoff','seller intent')),
      'availability',jsonb_build_object('conflicts','[]'::jsonb,'evidence','No contrary disposition found','first_call_question','What resolution is available?')));
  s.bot_source := 'co_jefferson_ned'; s.county := 'Jefferson'; s.raw_payload := base;
  if not public.co_first_trace_review_ready(s) then raise exception 'CO review regression: complete review with unknown payoff/intent must pass'; end if;
  foreach changed in array array[
    jsonb_set(base,'{pilot_review,economics,deadline}','null'::jsonb),
    jsonb_set(base,'{pilot_review,economics,deadline}',to_jsonb('2000-01-01'::text)),
    jsonb_set(base,'{pilot_review,economics,deadline}',to_jsonb('invalid'::text)),
    jsonb_set(base,'{pilot_review,event,status}',to_jsonb('unknown'::text)),
    jsonb_set(base,'{pilot_review,event,checked_on}',to_jsonb(((today::date)-5)::text)),
    jsonb_set(base,'{pilot_review,decider,verified}','false'::jsonb),
    jsonb_set(base,'{pilot_review,economics,value}','0'::jsonb),
    jsonb_set(base,'{pilot_review,economics,value}','-1'::jsonb),
    jsonb_set(base,'{pilot_review,state}',to_jsonb('TN'::text)),
    jsonb_set(base,'{pilot_review,county}',to_jsonb('arapahoe'::text)),
    jsonb_set(base,'{pilot_review,lane}',to_jsonb('tax'::text)),
    jsonb_set(base,'{pilot_review,property_key}',to_jsonb('tn|jefferson|a:1 EXAMPLE ST'::text)),
    jsonb_set(base,'{pilot_review,manual}','false'::jsonb),
    jsonb_set(base,'{pilot_review,route}',to_jsonb('research_hold'::text)),
    jsonb_set(base,'{state}',to_jsonb('TN'::text)),
    '{}'::jsonb
  ] loop
    s.raw_payload := changed;
    if public.co_first_trace_review_ready(s) then raise exception 'CO review regression: incomplete or conflicting review released'; end if;
  end loop;
  s.raw_payload := jsonb_set(base,'{pilot_review,event,checked_on}',to_jsonb(((today::date)-4)::text));
  if not public.co_first_trace_review_ready(s) then raise exception 'CO review regression: shared four-day freshness boundary rejected'; end if;
  s.raw_payload := base; s.bot_source := 'tn_legal';
  if public.co_first_trace_review_ready(s) then raise exception 'CO review regression: Tennessee Jefferson source released'; end if;
end;
$checks$;

do $migration$
declare definition text; anchor text := 'SELECT array_remove(ARRAY[';
  guard text := E'\n    CASE WHEN (s.bot_source IN (''co_arapahoe_ned'',''co_jefferson_ned'') OR s.raw_payload->>''state'' = ''CO'' OR s.raw_payload->>''co_public_report'' = ''true'') AND NOT public.co_first_trace_review_ready(s) THEN ''co_public_report_research'' END,';
begin
  definition := pg_get_functiondef('public.lead_quality_reasons(public.homeowner_requests_staging)'::regprocedure);
  if strpos(definition, 'co_public_report_research') = 0 then
    if (length(definition)-length(replace(definition,anchor,'')))/length(anchor) <> 1 then
      raise exception 'Expected existing reason array; review current scoring definition';
    end if;
    execute replace(definition,anchor,anchor || guard);
  end if;
end;
$migration$;
commit;
