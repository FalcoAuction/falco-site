-- Rejected source identities survive payload cleanup. No historical row is deleted.
create table if not exists public.staging_source_suppressions (
  bot_source text not null, pipeline_lead_key text not null, reason text not null,
  recorded_at timestamptz not null default now(), primary key (bot_source, pipeline_lead_key)
);
alter table public.staging_source_suppressions enable row level security;
revoke all on public.staging_source_suppressions from anon, authenticated;
grant all on public.staging_source_suppressions to service_role;
create index if not exists staging_source_identity_lookup
  on public.homeowner_requests_staging (bot_source, pipeline_lead_key);
insert into public.staging_source_suppressions (bot_source, pipeline_lead_key, reason)
select bot_source, pipeline_lead_key, 'Existing rejected record'
from public.homeowner_requests_staging
where staging_status = 'rejected' and bot_source is not null and pipeline_lead_key is not null
on conflict do nothing;

create or replace function public.guard_staging_source_identity() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.bot_source is null or new.pipeline_lead_key is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.bot_source || '|' || new.pipeline_lead_key, 0));
  if exists (select 1 from public.staging_source_suppressions s
             where s.bot_source = new.bot_source and s.pipeline_lead_key = new.pipeline_lead_key)
     or exists (select 1 from public.homeowner_requests_staging s
                where s.bot_source = new.bot_source and s.pipeline_lead_key = new.pipeline_lead_key) then
    return null;
  end if;
  return new;
end $$;

create or replace function public.record_staging_suppression() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if old.staging_status = 'rejected' and old.bot_source is not null and old.pipeline_lead_key is not null then
      insert into public.staging_source_suppressions (bot_source, pipeline_lead_key, reason)
      values (old.bot_source, old.pipeline_lead_key, coalesce(old.rejection_reason, 'Rejected record removed'))
      on conflict do nothing;
    end if;
    return old;
  end if;
  if new.bot_source is null or new.pipeline_lead_key is null then return new; end if;
  if new.staging_status = 'rejected' then
    insert into public.staging_source_suppressions (bot_source, pipeline_lead_key, reason)
    values (new.bot_source, new.pipeline_lead_key, coalesce(new.rejection_reason, 'Rejected record'))
    on conflict do nothing;
  elsif tg_op = 'UPDATE' and old.staging_status = 'rejected' and new.staging_status = 'pending' then
    -- Explicit re-open of the existing case. Collection alone never reopens it.
    delete from public.staging_source_suppressions
    where bot_source = new.bot_source and pipeline_lead_key = new.pipeline_lead_key;
  end if;
  return new;
end $$;
revoke all on function public.guard_staging_source_identity() from public;
revoke all on function public.record_staging_suppression() from public;
drop trigger if exists staging_source_identity_guard on public.homeowner_requests_staging;
create trigger staging_source_identity_guard before insert on public.homeowner_requests_staging
for each row execute function public.guard_staging_source_identity();
drop trigger if exists staging_source_suppression_record on public.homeowner_requests_staging;
create trigger staging_source_suppression_record after insert or update or delete on public.homeowner_requests_staging
for each row execute function public.record_staging_suppression();
