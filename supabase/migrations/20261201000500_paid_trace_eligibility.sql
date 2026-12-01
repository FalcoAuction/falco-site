-- Paid contact enrichment must consume current final clearance, not raw rank.
begin;
create function public.paid_trace_eligibility(p_slug text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.homeowner_requests_staging%rowtype; p jsonb; card jsonb;
  n integer; g bigint; today date := (clock_timestamp() at time zone 'UTC')::date;
begin
  if not coalesce((select enabled from public.automation_controls where name='paid_data'),false) then
    return jsonb_build_object('ok',false,'reason','paid_data_disabled');
  end if;
  if p_slug is null or btrim(p_slug)='' then return jsonb_build_object('ok',false,'reason','missing_identity'); end if;
  select count(*) into n from public.homeowner_requests_staging
    where pipeline_lead_key=p_slug and staging_status in ('pending','verified','promoted');
  if n<>1 then return jsonb_build_object('ok',false,'reason','missing_or_ambiguous_staging'); end if;
  select * into s from public.homeowner_requests_staging
    where pipeline_lead_key=p_slug and staging_status in ('pending','verified','promoted') for share;
  p := s.raw_payload->'pretrace_check'; card := s.raw_payload->'pilot_review';
  select generation into g from public.pretrace_context_state where singleton;
  if p->>'version' is distinct from 'pretrace-check-2' or p->>'queue' is distinct from 'trace_now'
     or card->>'route' is distinct from 'first_trace_review'
     or p->'review_snapshot' is distinct from card
     or jsonb_typeof(p->'context_generation') is distinct from 'number'
     or g is null or (p->>'context_generation')::bigint is distinct from g
     or coalesce(p->>'checked_on','')='' or coalesce(p->>'recheck_on','')=''
     or (p->>'checked_on')::date > today or (p->>'recheck_on')::date <= today
     or coalesce(nullif(p->>'deadline','')::date <= today,false)
     or nullif(card->>'property_key','') is null or nullif(card->>'owner_group_key','') is null then
    return jsonb_build_object('ok',false,'reason','final_clearance_missing_or_stale');
  end if;
  if nullif(btrim(s.phone),'') is not null or nullif(btrim(s.email),'') is not null then
    return jsonb_build_object('ok',false,'reason','existing_contact');
  end if;
  if exists(select 1 from public.homeowner_requests h where h.pipeline_lead_key=p_slug
     and (nullif(btrim(h.phone),'') is not null or nullif(btrim(h.email),'') is not null
          or h.last_contacted_at is not null or h.skiptrace_fetched_at is not null)) then
    return jsonb_build_object('ok',false,'reason','existing_live_contact_or_lookup');
  end if;
  if exists(select 1 from public.homeowner_requests h where h.pipeline_lead_key=p_slug
    and lower(regexp_replace(btrim(coalesce(h.property_address,'')),'\s+',' ','g'))
       is distinct from lower(regexp_replace(btrim(coalesce(s.property_address,'')),'\s+',' ','g'))) then
    return jsonb_build_object('ok',false,'reason','live_property_mismatch');
  end if;
  if exists(select 1 from public.homeowner_requests h where h.pipeline_lead_key=p_slug
    and lower(btrim(coalesce(nullif(h.owner_name_records,''),h.full_name,'')))
       is distinct from lower(btrim(coalesce(nullif(s.owner_name_records,''),s.full_name,'')))) then
    return jsonb_build_object('ok',false,'reason','live_owner_mismatch');
  end if;
  return jsonb_build_object('ok',true,'staging_id',s.id,'generation',s.pretrace_generation);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return jsonb_build_object('ok',false,'reason','invalid_clearance');
end $$;
revoke all on function public.paid_trace_eligibility(text) from public,anon,authenticated;
grant execute on function public.paid_trace_eligibility(text) to service_role;
notify pgrst,'reload schema';
commit;
