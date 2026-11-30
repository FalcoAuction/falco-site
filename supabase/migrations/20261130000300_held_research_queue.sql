begin;

create table public.held_research_tasks (
  lead_id uuid primary key references public.homeowner_requests_staging(id) on delete cascade,
  fingerprint text not null check (btrim(fingerprint) <> ''),
  lane text not null check (btrim(lane) <> ''),
  priority integer not null,
  status text not null default 'queued'
    check (status in ('queued','running','blocked','human_required','done','retry')),
  attempts integer not null default 0 check (attempts between 0 and 3),
  next_attempt_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  check ((status = 'running' and lease_token is not null and lease_until is not null)
    or (status <> 'running' and lease_token is null and lease_until is null))
);
create index held_research_tasks_ready on public.held_research_tasks(priority, next_attempt_at, lead_id)
  where status in ('queued','retry');
create index held_research_tasks_expired on public.held_research_tasks(lease_until)
  where status = 'running';

-- Staging cleanup removes tasks; evidence retains its lead ID and facts independently.
create table public.held_research_attempts (
  id bigint generated always as identity primary key,
  lead_id uuid not null,
  fingerprint text not null,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
create index held_research_attempts_lead on public.held_research_attempts(lead_id, id);
alter table public.held_research_tasks enable row level security;
alter table public.held_research_attempts enable row level security;
revoke all on public.held_research_tasks, public.held_research_attempts from public, anon, authenticated, service_role;
grant select, insert, update on public.held_research_tasks to service_role;
grant select, insert on public.held_research_attempts to service_role;
revoke all on sequence public.held_research_attempts_id_seq from public, anon, authenticated, service_role;
grant usage on sequence public.held_research_attempts_id_seq to service_role;
create policy held_research_tasks_service on public.held_research_tasks to service_role using (true) with check (true);
create policy held_research_attempts_read on public.held_research_attempts for select to service_role using (true);
create policy held_research_attempts_append on public.held_research_attempts for insert to service_role with check (true);

create function public.enqueue_held_research(p_tasks jsonb)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_input record;
  v_task public.held_research_tasks%rowtype;
  v_inserted integer := 0;
  v_reset integer := 0;
  v_updated integer := 0;
  v_deferred integer := 0;
begin
  if jsonb_typeof(p_tasks) is distinct from 'array' then
    raise exception 'p_tasks must be an array' using errcode = '22023';
  end if;
  -- Reject malformed entries before writing; duplicates are rejected, not ordered arbitrarily.
  if exists (select 1 from jsonb_array_elements(p_tasks) e
    where jsonb_typeof(e) is distinct from 'object'
      or jsonb_typeof(e->'lead_id') is distinct from 'string'
      or jsonb_typeof(e->'fingerprint') is distinct from 'string'
      or coalesce(btrim(e->>'fingerprint'), '') = ''
      or jsonb_typeof(e->'lane') is distinct from 'string'
      or coalesce(btrim(e->>'lane'), '') = ''
      or jsonb_typeof(e->'priority') is distinct from 'number') then
    raise exception 'Each task requires lead_id, fingerprint, lane and integer priority' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_tasks) e group by (e->>'lead_id')::uuid having count(*) > 1) then
    raise exception 'Duplicate lead_id' using errcode = '22023';
  end if;
  for v_input in
    select (e->>'lead_id')::uuid as lead_id, e->>'fingerprint' as fingerprint,
      e->>'lane' as lane, (e->>'priority')::integer as priority
    from jsonb_array_elements(p_tasks) e order by (e->>'lead_id')::uuid
  loop
    insert into public.held_research_tasks(lead_id, fingerprint, lane, priority)
      values (v_input.lead_id, v_input.fingerprint, v_input.lane, v_input.priority)
      on conflict (lead_id) do nothing;
    if found then
      v_inserted := v_inserted + 1;
      continue;
    end if;
    select * into strict v_task from public.held_research_tasks where lead_id = v_input.lead_id for update;
    if v_task.fingerprint is distinct from v_input.fingerprint
       and not (v_task.status = 'running' and v_task.lease_until > clock_timestamp()) then
      update public.held_research_tasks set fingerprint = v_input.fingerprint, lane = v_input.lane,
        priority = v_input.priority, status = 'queued', attempts = 0, next_attempt_at = clock_timestamp(),
        lease_token = null, lease_until = null, updated_at = clock_timestamp() where lead_id = v_input.lead_id;
      v_reset := v_reset + 1;
    else
      -- A caller must re-enqueue a changed fingerprint after the active lease ends.
      -- Keep its fingerprint/lane intact so its result is never attributed to new work.
      update public.held_research_tasks set priority = v_input.priority, updated_at = clock_timestamp()
        where lead_id = v_input.lead_id;
      if v_task.fingerprint is distinct from v_input.fingerprint then
        v_deferred := v_deferred + 1;
      else
        v_updated := v_updated + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'reset', v_reset, 'updated', v_updated, 'deferred', v_deferred);
end $$;

create function public.claim_held_research(p_limit integer default 5)
returns setof public.held_research_tasks
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if p_limit is null or p_limit < 1 then
    raise exception 'p_limit must be positive' using errcode = '22023';
  end if;
  -- A crash consumes the claim's attempt. Exhausted expired leases must not stay running forever.
  with exhausted as (
    select lead_id from public.held_research_tasks
    where attempts >= 3 and (status in ('queued','retry')
      or (status = 'running' and lease_until <= clock_timestamp()))
    order by lead_id for update skip locked
  )
  update public.held_research_tasks t set status = 'blocked', lease_token = null,
    lease_until = null, updated_at = clock_timestamp() from exhausted e where t.lead_id = e.lead_id;
  return query
  with ready as (
    select lead_id from public.held_research_tasks
    where attempts < 3 and ((status in ('queued','retry') and next_attempt_at <= clock_timestamp())
      or (status = 'running' and lease_until <= clock_timestamp()))
    order by priority, next_attempt_at, lead_id limit p_limit for update skip locked
  )
  update public.held_research_tasks t set status = 'running', attempts = t.attempts + 1,
    lease_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '15 minutes',
    updated_at = clock_timestamp() from ready r where t.lead_id = r.lead_id returning t.*;
end $$;

create function public.finish_held_research(
  p_lead_id uuid, p_token uuid, p_fingerprint text, p_result jsonb,
  p_status text, p_expected_generation bigint, p_patch jsonb default '{}'
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_task public.held_research_tasks%rowtype;
  v_staging public.homeowner_requests_staging%rowtype;
  v_manual jsonb;
  v_conflict text;
  v_status text;
begin
  if p_status is null or p_status not in ('blocked','human_required','done','retry') then
    raise exception 'Invalid completion status' using errcode = '22023';
  end if;
  if jsonb_typeof(p_result) is distinct from 'object' or jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'Result and patch must be objects' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k where k not in ('pilot_review','cre_review')) then
    raise exception 'Only pilot_review and cre_review may be patched' using errcode = '22023';
  end if;
  select * into v_task from public.held_research_tasks where lead_id = p_lead_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'task_missing'); end if;
  if v_task.status <> 'running' or v_task.lease_token is distinct from p_token
     or v_task.fingerprint is distinct from p_fingerprint or v_task.lease_until <= clock_timestamp() then
    return jsonb_build_object('ok', false, 'reason', 'lease_conflict');
  end if;
  if p_patch <> '{}'::jsonb then
    select * into v_staging from public.homeowner_requests_staging where id = p_lead_id for update;
    -- The staging lock can wait beyond the lease deadline; check again after obtaining it.
    if v_task.lease_until <= clock_timestamp() then
      return jsonb_build_object('ok', false, 'reason', 'lease_conflict');
    end if;
    if not found then v_conflict := 'staging_missing';
    elsif p_expected_generation is null or v_staging.pretrace_generation is distinct from p_expected_generation then
      v_conflict := 'generation_conflict';
    elsif v_staging.staging_status is not distinct from 'rejected' then
      v_conflict := 'staging_rejected';
    elsif v_staging.raw_payload is not null and jsonb_typeof(v_staging.raw_payload) <> 'object' then
      v_conflict := 'invalid_raw_payload';
    else
      v_manual := v_staging.raw_payload->'pilot_review'->'manual';
      -- Python merge_review uses truthiness, including nonempty strings/arrays/objects.
      if p_patch ? 'pilot_review' and v_manual is not null
         and v_manual not in ('null'::jsonb, 'false'::jsonb, '0'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)
         and (p_patch->'pilot_review') is distinct from (v_staging.raw_payload->'pilot_review') then
        v_conflict := 'manual_review';
      end if;
    end if;
    if v_conflict is null then
      -- Existing staging triggers invalidate pretrace clearance and increment generation.
      update public.homeowner_requests_staging
        set raw_payload = coalesce(raw_payload, '{}'::jsonb) || p_patch where id = p_lead_id;
    end if;
  end if;
  v_status := case when v_conflict is not null then 'retry' else p_status end;
  if v_status = 'retry' and v_task.attempts >= 3 then v_status := 'blocked'; end if;
  update public.held_research_tasks set status = v_status,
    next_attempt_at = case when v_status = 'retry' then clock_timestamp() + interval '1 day' else next_attempt_at end,
    lease_token = null, lease_until = null, updated_at = clock_timestamp() where lead_id = p_lead_id;
  -- Server-owned outcome overrides any worker claim, atomically with task/staging writes.
  insert into public.held_research_attempts(lead_id, fingerprint, result)
    values (p_lead_id, p_fingerprint,
      p_result || jsonb_build_object('commit_outcome', jsonb_build_object(
        'status', v_status, 'conflict', v_conflict,
        'patched', p_patch <> '{}'::jsonb and v_conflict is null)));
  return jsonb_build_object('ok', v_conflict is null, 'status', v_status,
    'reason', v_conflict, 'patched', p_patch <> '{}'::jsonb and v_conflict is null);
end $$;

revoke all on function public.enqueue_held_research(jsonb), public.claim_held_research(integer),
  public.finish_held_research(uuid,uuid,text,jsonb,text,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.enqueue_held_research(jsonb), public.claim_held_research(integer),
  public.finish_held_research(uuid,uuid,text,jsonb,text,bigint,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
