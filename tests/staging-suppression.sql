do $$ begin if current_setting('port') <> '55439' or inet_server_addr() <> '127.0.0.1'::inet then raise exception 'Synthetic test requires the isolated local audit database'; end if; end $$;
-- Synthetic local PostgreSQL only. Run in a disposable database with ON_ERROR_STOP.
create role anon; create role authenticated; create role service_role;
create table public.homeowner_requests_staging (
 id uuid primary key default gen_random_uuid(), bot_source text, pipeline_lead_key text,
 staging_status text default 'pending', rejection_reason text, raw_payload jsonb default '{}',
 phone_metadata jsonb default '{}', property_address text
);
create function public.lead_quality_reasons(s public.homeowner_requests_staging) returns text[] language sql stable as $function$
  SELECT array_remove(ARRAY[
    null::text
  ], null)
$function$;
create table public.crm_ranked_opportunities (staging_id uuid, bot_source text);
create view public.crm_visible_opportunities as select * from public.crm_ranked_opportunities;
\i supabase/migrations/20261128000100_staging_suppression.sql
\i supabase/migrations/20261128000100_staging_suppression.sql
\i supabase/migrations/20261128000200_current_code_cases.sql
\i supabase/migrations/20261128000200_current_code_cases.sql
insert into public.homeowner_requests_staging(bot_source,pipeline_lead_key,staging_status) values ('test','rejected','rejected');
delete from public.homeowner_requests_staging where pipeline_lead_key='rejected';
insert into public.homeowner_requests_staging(bot_source,pipeline_lead_key) values ('test','rejected');
insert into public.homeowner_requests_staging(bot_source,pipeline_lead_key) values ('test','active'),('test','active');
insert into public.homeowner_requests_staging(bot_source,pipeline_lead_key,staging_status) values ('test','reopen','rejected');
update public.homeowner_requests_staging set staging_status='pending' where pipeline_lead_key='reopen';
do $$ begin
 if exists(select 1 from public.homeowner_requests_staging where pipeline_lead_key='rejected') then raise exception 'Rejected key recreated'; end if;
 if (select count(*) from public.homeowner_requests_staging where pipeline_lead_key='active') <> 1 then raise exception 'Duplicate inserted'; end if;
 if exists(select 1 from public.staging_source_suppressions where pipeline_lead_key='reopen') then raise exception 'Explicit reopen failed'; end if;
end $$;
insert into public.homeowner_requests_staging(bot_source,pipeline_lead_key,property_address,raw_payload)
values ('johnson_city_bdsr','old-hearing','1 Test St, Johnson City, TN',jsonb_build_object('johnson_city_bdsr',jsonb_build_object(
 'case_number','CEPM202600001','address','1 Test St','source_url','https://johnsoncitytn.civicweb.net/document/123/a.pdf',
 'checked_on',current_date::text,'meeting_on',(current_date-1)::text,'stage','hearing_listed')));
insert into public.crm_ranked_opportunities select id,bot_source from public.homeowner_requests_staging where pipeline_lead_key='old-hearing';
do $$ begin
 if exists(select 1 from public.crm_visible_opportunities) then raise exception 'Expired hearing stayed visible'; end if;
 if not exists(select 1 from public.homeowner_requests_staging s where pipeline_lead_key='old-hearing' and 'code_case_not_current'=any(public.lead_quality_reasons(s))) then raise exception 'Ranking missed stale case'; end if;
end $$;
update public.homeowner_requests_staging set raw_payload=jsonb_set(raw_payload,'{johnson_city_bdsr,meeting_on}',to_jsonb((current_date+7)::text)) where pipeline_lead_key='old-hearing';
do $$ begin
 if (select count(*) from public.crm_visible_opportunities) <> 1 then raise exception 'Current sourced hearing excluded'; end if;
end $$;
update public.homeowner_requests_staging set raw_payload=jsonb_set(raw_payload,'{johnson_city_bdsr,stage}','"docket_removal_reported"') where pipeline_lead_key='old-hearing';
do $$ begin
 if exists(select 1 from public.crm_visible_opportunities) then raise exception 'Removed case stayed visible'; end if;
end $$;
