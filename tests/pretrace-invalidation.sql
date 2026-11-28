do $$ begin if current_setting('port') <> '55439' or inet_server_addr() <> '127.0.0.1'::inet then raise exception 'Synthetic test requires the isolated local audit database'; end if; end $$;
create table if not exists public.dialer_lead_workflow(listing_slug text primary key, status text);
alter table public.homeowner_requests_staging add column if not exists property_value numeric;
alter table public.homeowner_requests_staging add column if not exists trustee_sale_date date;
\i supabase/migrations/20261128000300_pretrace_invalidation.sql
\i supabase/migrations/20261128000300_pretrace_invalidation.sql
\i supabase/migrations/20261128000400_candidate_deadlines.sql
insert into public.homeowner_requests_staging(bot_source,pipeline_lead_key,property_value,raw_payload)
values('test','clearance',200000,'{"pilot_review":{"route":"first_trace_review"}}');
update public.homeowner_requests_staging set property_value=200000,raw_payload=raw_payload-'pretrace_check' where pipeline_lead_key='clearance';
do $$ declare sid uuid; snapshot jsonb; result jsonb; n int; begin
 select jsonb_build_object('version','pretrace-check-2','queue','trace_now','context_generation',generation) into result from public.pretrace_context_state where singleton;
 select id,to_jsonb(s) into sid,snapshot from public.homeowner_requests_staging s where pipeline_lead_key='clearance';
 select count(*) into n from public.write_pretrace_check(sid,snapshot,result);
 if n <> 1 then raise exception 'Fresh snapshot refused'; end if;
 if not exists(select 1 from public.homeowner_requests_staging where id=sid and raw_payload ? 'pretrace_check') then raise exception 'Clearance not saved'; end if;
 select to_jsonb(s) into snapshot from public.homeowner_requests_staging s where id=sid;
 update public.homeowner_requests_staging set property_value=210000 where id=sid;
 if exists(select 1 from public.homeowner_requests_staging where id=sid and raw_payload ? 'pretrace_check') then raise exception 'Value change kept clearance'; end if;
 select count(*) into n from public.write_pretrace_check(sid,snapshot,result);
 if n <> 0 then raise exception 'Stale snapshot overwritten'; end if;
 select to_jsonb(s) into snapshot from public.homeowner_requests_staging s where id=sid;
 perform public.write_pretrace_check(sid,snapshot,result);
 insert into public.dialer_lead_workflow values('clearance','do_not_contact') on conflict(listing_slug) do update set status=excluded.status;
 if exists(select 1 from public.homeowner_requests_staging s, public.pretrace_context_state c where s.id=sid and (s.raw_payload->'pretrace_check'->>'context_generation')::bigint=c.generation) then raise exception 'Workflow change kept valid clearance'; end if;
end $$;

do $$ declare sid uuid; snapshot jsonb; result jsonb; n int; begin
 select jsonb_build_object('version','pretrace-check-2','queue','trace_now','context_generation',generation) into result from public.pretrace_context_state where singleton;
 select id,to_jsonb(s) into sid,snapshot from public.homeowner_requests_staging s where pipeline_lead_key='clearance';
 -- No clearance exists yet. An arriving hold must still fence the stale calculation.
 update public.dialer_lead_workflow set status='closed_lost' where listing_slug='clearance';
 select count(*) into n from public.write_pretrace_check(sid,snapshot,result);
 if n <> 0 then raise exception 'Concurrent workflow update did not fence stale calculation'; end if;
end $$;
