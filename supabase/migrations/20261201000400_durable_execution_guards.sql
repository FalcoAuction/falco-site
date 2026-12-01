-- Shared safety state survives serverless restarts and concurrent requests.
begin;

create table public.automation_controls (
  name text primary key check (name in ('paid_data','outreach')),
  enabled boolean not null default false
);
insert into public.automation_controls(name) values ('paid_data'),('outreach');
alter table public.automation_controls enable row level security;
revoke all on public.automation_controls from public, anon, authenticated, service_role;
grant select on public.automation_controls to service_role;

create table public.request_rate_buckets (
  key text primary key check (length(key) = 64),
  requests integer not null,
  expires_at timestamptz not null
);
create index request_rate_buckets_expiry on public.request_rate_buckets(expires_at);
alter table public.request_rate_buckets enable row level security;
revoke all on public.request_rate_buckets from public, anon, authenticated, service_role;

create function public.consume_request_limit(p_key text, p_limit integer, p_window_seconds integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer; v_expiry timestamptz; v_now timestamptz := clock_timestamp();
begin
  if p_key is null or p_key !~ '^[a-f0-9]{64}$' or p_limit is null or p_limit not between 1 and 1000
     or p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    raise exception 'Invalid rate limit request' using errcode = '22023';
  end if;
  -- Bounded retention cleanup, never a whole-table scan on a request.
  delete from public.request_rate_buckets where key in
    (select key from public.request_rate_buckets where expires_at < v_now - interval '1 day'
     order by expires_at limit 100 for update skip locked);
  insert into public.request_rate_buckets as b(key, requests, expires_at)
  values (p_key, 1, v_now + make_interval(secs => p_window_seconds))
  on conflict (key) do update set
    requests = case when b.expires_at <= v_now then 1 else least(b.requests + 1, p_limit + 1) end,
    expires_at = case when b.expires_at <= v_now then excluded.expires_at else b.expires_at end
  returning requests, expires_at into v_count, v_expiry;
  return jsonb_build_object('allowed', v_count <= p_limit,
    'retry_after', greatest(1, ceil(extract(epoch from v_expiry - v_now))::integer));
end $$;

create table public.sms_webhook_claims (
  message_sid text primary key check (message_sid ~ '^(SM|MM)[a-fA-F0-9]{32}$'),
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  claimed_at timestamptz not null default clock_timestamp()
);
alter table public.sms_webhook_claims enable row level security;
revoke all on public.sms_webhook_claims from public, anon, authenticated, service_role;
grant select on public.sms_webhook_claims to service_role;

create function public.claim_sms_webhook(p_sid text, p_digest text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_digest text;
begin
  if not coalesce((select enabled from public.automation_controls where name='outreach'), false) then
    return jsonb_build_object('ok',false,'reason','outreach_disabled');
  end if;
  if p_sid is null or p_sid !~ '^(SM|MM)[a-fA-F0-9]{32}$'
     or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid webhook identity' using errcode = '22023';
  end if;
  insert into public.sms_webhook_claims(message_sid,digest) values (p_sid,p_digest)
    on conflict do nothing returning digest into v_digest;
  if found then return jsonb_build_object('ok',true,'reason','claimed'); end if;
  select digest into v_digest from public.sms_webhook_claims where message_sid=p_sid;
  return jsonb_build_object('ok',false,'reason',case when v_digest=p_digest then 'duplicate' else 'payload_conflict' end);
end $$;

create function public.reserve_outreach_send(
  p_campaign_id uuid, p_contact_id uuid, p_to_email text, p_draft_id uuid default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_campaign public.outreach_campaigns%rowtype; v_contact public.outreach_contacts%rowtype;
  v_draft public.outreach_drafts%rowtype; v_email text := lower(btrim(p_to_email));
  v_id uuid; v_used integer; v_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if not coalesce((select enabled from public.automation_controls where name='outreach'), false) then
    return jsonb_build_object('ok',false,'reason','outreach_disabled');
  end if;
  select * into v_campaign from public.outreach_campaigns where id=p_campaign_id for update;
  if not found or v_campaign.status <> 'active' or v_campaign.channel <> 'email' then
    return jsonb_build_object('ok',false,'reason','campaign_inactive');
  end if;
  if v_email is null or v_email = '' then return jsonb_build_object('ok',false,'reason','missing_email'); end if;
  -- Serialize the recipient across campaigns as well as each campaign's budget.
  perform pg_advisory_xact_lock(hashtextextended('outreach:' || v_email,0));
  select * into v_contact from public.outreach_contacts where id=p_contact_id for share;
  if not found or v_contact.email is distinct from v_email then
    return jsonb_build_object('ok',false,'reason','contact_changed');
  end if;
  if p_draft_id is not null then
    select * into v_draft from public.outreach_drafts where id=p_draft_id for update;
    if not found or v_draft.status <> 'approved' or v_draft.send_id is not null or v_draft.contact_id is distinct from p_contact_id
       or v_draft.to_email is distinct from v_email
       or v_campaign.slug is distinct from (case v_draft.signal when 'probate_notice' then 'estate-attorney-signal'
          when 'trustee_case' then 'trustee-signal' else null end) then
      return jsonb_build_object('ok',false,'reason','draft_changed');
    end if;
  elsif v_contact.kind is distinct from v_campaign.audience_kind then
    return jsonb_build_object('ok',false,'reason','audience_changed');
  end if;
  if exists(select 1 from public.outreach_suppressions where email=v_email) then
    return jsonb_build_object('ok',false,'reason','suppressed');
  end if;
  -- Count reservations and ambiguous/failed provider attempts conservatively.
  select count(*) into v_used from public.outreach_sends
    where campaign_id=p_campaign_id and created_at>=v_start and status<>'suppressed';
  if v_used>=v_campaign.daily_cap then return jsonb_build_object('ok',false,'reason','daily_cap'); end if;
  if exists(select 1 from public.outreach_sends where to_email=v_email
    and status<>'suppressed' and created_at >= clock_timestamp()-interval '7 days') then
    return jsonb_build_object('ok',false,'reason','recipient_cooldown');
  end if;
  insert into public.outreach_sends(campaign_id,contact_id,draft_id,channel,to_email,status)
    values(p_campaign_id,p_contact_id,p_draft_id,'email',v_email,'queued')
    on conflict do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('ok',false,'reason','already_reserved'); end if;
  if p_draft_id is not null then
    update public.outreach_drafts set send_id=v_id,updated_at=clock_timestamp() where id=p_draft_id;
  end if;
  return jsonb_build_object('ok',true,'id',v_id,
    'reserved_subject',case when p_draft_id is not null then v_draft.subject else v_campaign.subject end,
    'reserved_body_text',case when p_draft_id is not null then v_draft.body_text else v_campaign.body_text end);
end $$;

create table public.outbound_attempts (
  id uuid primary key default gen_random_uuid(),
  channel text not null check(channel='sms'),
  attempt_key uuid not null unique,
  budget_day date not null,
  reserved_at timestamptz not null default clock_timestamp()
);
create index outbound_attempts_budget on public.outbound_attempts(channel,budget_day);
alter table public.outbound_attempts enable row level security;
revoke all on public.outbound_attempts from public,anon,authenticated,service_role;
grant select on public.outbound_attempts to service_role;
create function public.reserve_outbound_attempt(p_channel text,p_key uuid,p_limit integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d date := (clock_timestamp() at time zone 'UTC')::date; n integer; v_id uuid;
begin
  if not coalesce((select enabled from public.automation_controls where name='outreach'),false) then
    return jsonb_build_object('ok',false,'reason','outreach_disabled');
  end if;
  if p_channel is distinct from 'sms' or p_key is null or p_limit is null or p_limit not between 1 and 500 then
    raise exception 'Invalid outbound reservation' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('outbound:'||p_channel||':'||d::text,0));
  if exists(select 1 from public.outbound_attempts where attempt_key=p_key) then
    return jsonb_build_object('ok',false,'reason','already_reserved');
  end if;
  select count(*) into n from public.outbound_attempts where channel=p_channel and budget_day=d;
  if n>=p_limit then return jsonb_build_object('ok',false,'reason','daily_cap'); end if;
  insert into public.outbound_attempts(channel,attempt_key,budget_day) values(p_channel,p_key,d) returning id into v_id;
  return jsonb_build_object('ok',true,'id',v_id);
end $$;

revoke all on function public.consume_request_limit(text,integer,integer),
  public.claim_sms_webhook(text,text),public.reserve_outreach_send(uuid,uuid,text,uuid),
  public.reserve_outbound_attempt(text,uuid,integer) from public,anon,authenticated;
grant execute on function public.consume_request_limit(text,integer,integer),
  public.claim_sms_webhook(text,text),public.reserve_outreach_send(uuid,uuid,text,uuid),
  public.reserve_outbound_attempt(text,uuid,integer) to service_role;
notify pgrst,'reload schema';
commit;
