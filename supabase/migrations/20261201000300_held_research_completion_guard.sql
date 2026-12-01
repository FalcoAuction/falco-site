-- A stale worker must not park a lead whose evidence changed, even with no card patch.
begin;

create or replace function public.finish_held_research(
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
  -- Evidence-only results can park a lead too: guard every completion.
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
  if v_conflict is null and p_patch <> '{}'::jsonb then
    -- Existing staging triggers invalidate pretrace clearance and increment generation.
    update public.homeowner_requests_staging
      set raw_payload = coalesce(raw_payload, '{}'::jsonb) || p_patch where id = p_lead_id;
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

-- CREATE OR REPLACE preserves the existing service-role-only ACL.
notify pgrst, 'reload schema';
commit;
