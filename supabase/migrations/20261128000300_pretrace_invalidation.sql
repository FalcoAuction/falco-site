-- A stored clearance cannot survive a material staging or CRM update.
alter table public.homeowner_requests_staging add column if not exists pretrace_generation bigint not null default 0;
create or replace function public.invalidate_changed_pretrace() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.raw_payload - 'pretrace_check') is distinct from (old.raw_payload - 'pretrace_check')
     or new.phone_metadata is distinct from old.phone_metadata
     or (to_jsonb(new) - array['raw_payload','phone_metadata','updated_at','last_seen_at','scraper_run_id'])
        is distinct from (to_jsonb(old) - array['raw_payload','phone_metadata','updated_at','last_seen_at','scraper_run_id']) then
    new.raw_payload := new.raw_payload - 'pretrace_check';
    new.pretrace_generation := old.pretrace_generation + 1;
  end if;
  return new;
end $$;
drop trigger if exists staging_pretrace_invalidate on public.homeowner_requests_staging;
create trigger staging_pretrace_invalidate before update on public.homeowner_requests_staging
for each row execute function public.invalidate_changed_pretrace();

create table if not exists public.pretrace_context_state (
  singleton boolean primary key default true check (singleton), generation bigint not null default 0
);
insert into public.pretrace_context_state(singleton) values (true) on conflict do nothing;
alter table public.pretrace_context_state enable row level security;
revoke all on public.pretrace_context_state from public, anon, authenticated;
grant select on public.pretrace_context_state to service_role;

-- Workflow/contact holds may affect other properties of the same owner.
-- Advance one context revision, avoiding a fan-out of row locks and payload rewrites.
-- Readers and the compare-and-set writer refuse a clearance for an older revision.
create or replace function public.invalidate_pretrace_workflow() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.pretrace_context_state set generation = generation + 1 where singleton;
  return null;
end $$;
revoke all on function public.invalidate_pretrace_workflow() from public;
do $$ declare t text; begin
  foreach t in array array['dialer_lead_workflow','dialer_activities','sms_outreach_state','outreach_suppressions'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists pretrace_workflow_invalidate on public.%I', t);
      execute format('create trigger pretrace_workflow_invalidate after insert or update or delete on public.%I for each statement execute function public.invalidate_pretrace_workflow()', t);
    end if;
  end loop;
end $$;

-- Contact/identity changes outside the workflow tables also invalidate group checks.
create or replace function public.invalidate_pretrace_identity() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare a jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
        b jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
        changed boolean;
begin
  if tg_table_name = 'homeowner_requests' then
    changed := jsonb_build_array(a->'status', a->'last_contacted_at', a->'skiptrace_fetched_at', a->'phone_metadata'->'sale_status')
      is distinct from jsonb_build_array(b->'status', b->'last_contacted_at', b->'skiptrace_fetched_at', b->'phone_metadata'->'sale_status');
  else
    if not (coalesce(a->'raw_payload','{}'::jsonb) ? 'pilot_review' or coalesce(b->'raw_payload','{}'::jsonb) ? 'pilot_review') then return null; end if;
    changed := jsonb_build_array(a->'staging_status', a->'phone', a->'email', a->'raw_payload'->'pilot_review'->'route', a->'raw_payload'->'pilot_review'->'owner_group_key', a->'raw_payload'->'pilot_review'->'property_key', a->'raw_payload'->'pilot_review'->'decider')
      is distinct from jsonb_build_array(b->'staging_status', b->'phone', b->'email', b->'raw_payload'->'pilot_review'->'route', b->'raw_payload'->'pilot_review'->'owner_group_key', b->'raw_payload'->'pilot_review'->'property_key', b->'raw_payload'->'pilot_review'->'decider');
  end if;
  if changed then
    update public.pretrace_context_state set generation = generation + 1 where singleton;
  end if;
  return null;
end $$;
revoke all on function public.invalidate_pretrace_identity() from public;
do $$ declare t text; begin
  foreach t in array array['homeowner_requests_staging','homeowner_requests'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists pretrace_identity_invalidate on public.%I', t);
      execute format('create trigger pretrace_identity_invalidate after insert or update or delete on public.%I for each row execute function public.invalidate_pretrace_identity()', t);
    end if;
  end loop;
end $$;

create or replace function public.write_pretrace_check(p_id uuid, p_expected jsonb, p_result jsonb)
returns setof uuid language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if not (p_expected ?& array['raw_payload','phone_metadata','staging_status','pretrace_generation'])
     or p_result->>'version' is distinct from 'pretrace-check-2' then
    raise exception 'Missing pretrace snapshot';
  end if;
  return query update public.homeowner_requests_staging s
    set raw_payload = jsonb_set(coalesce(s.raw_payload, '{}'::jsonb), '{pretrace_check}', p_result)
    where s.id = p_id and s.raw_payload->'pilot_review'->>'route' = 'first_trace_review'
      and (p_result->>'context_generation')::bigint = (select generation from public.pretrace_context_state where singleton)
      and not exists (select 1 from jsonb_each(p_expected) e where (to_jsonb(s)->e.key) is distinct from e.value)
    returning s.id;
end $$;
revoke all on function public.write_pretrace_check(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.write_pretrace_check(uuid,jsonb,jsonb) to service_role;
notify pgrst, 'reload schema';
