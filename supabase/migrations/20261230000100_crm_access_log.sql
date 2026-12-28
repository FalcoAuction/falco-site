-- CRM access log. One small row per request to a /crm page or an /api/crm
-- route, written by src/proxy.ts after it has decided, so there is a record of
-- who was turned away and what a signed-in session opened.
--
-- Additive only. One table and two functions. No existing table, view or
-- function is read or changed.
--
-- What a row holds: the time, the path (no query string), the method, the
-- outcome, the kind of request, a short keyed hash of the session's random
-- nonce when signed in, a short keyed hash of the client address, and the
-- first 60 characters of the user agent. It never holds the cookie, the
-- address itself, a query string, a header or a body.
--
-- The database is small, so the size is bounded here and not by the caller.
-- log_crm_access keeps, counted over the last 24 hours:
--   signed-in requests   one per session, path and method per minute; link
--                        prefetches one per session per minute; 500 a day
--                        (a session's first request is always kept, so a
--                        sign-in is never lost to the limit)
--   refused requests     every one, up to 30 a minute, 100 a day from one
--                        client and 300 a day in all
-- and on each write it deletes, up to 200 rows at a time, refused rows older
-- than 90 days and signed-in rows older than 30 days. Refusals are the
-- evidence of someone trying the door, so they are kept a full quarter.
-- Signed-in rows are most of the volume and answer "what did that session
-- open", which matters in the weeks after a sign-in looks wrong, so 30 days.
-- Under a sustained flood the table tops out near 42,000 rows (300 refused
-- a day for 90 days and 500 signed-in a day for 30), about 11 MB with its
-- indexes (measured in tests/crm-access-log-sql.cjs). Ordinary use is a few
-- thousand rows, about 1 MB.
--
-- Service role only, like crm_today_snapshot (RLS on, no policies, no grants
-- to anon or authenticated). The service role may read, and may write only
-- through log_crm_access: it has no insert, update or delete of its own, so
-- nothing with that key can edit or erase the record by table access.
--
-- Re-runnable. Rollback:
--   drop function if exists public.crm_access_summary();
--   drop function if exists public.log_crm_access(text, text, text, text, text, text, text);
--   drop table if exists public.crm_access_log;

create table if not exists public.crm_access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  path text not null check (char_length(path) between 1 and 120),
  method text not null check (char_length(method) between 1 and 8),
  outcome text not null check (outcome in ('allowed', 'signed_out', 'bad_cookie')),
  kind text not null check (kind in ('page', 'data', 'prefetch', 'api')),
  session text check (char_length(session) between 1 and 16),
  client text not null check (char_length(client) between 1 and 16),
  ua text not null default '' check (char_length(ua) <= 60),
  constraint crm_access_log_session_when_allowed check ((outcome = 'allowed') = (session is not null))
);

-- Every read and every limit is a time range. The second, partial index is
-- only for the 30-day cleanup of signed-in rows, so it never walks the older
-- refused rows that are still being kept.
create index if not exists crm_access_log_at_idx on public.crm_access_log (at);
create index if not exists crm_access_log_allowed_at_idx on public.crm_access_log (at) where outcome = 'allowed';

alter table public.crm_access_log enable row level security;
revoke all on public.crm_access_log from public, anon, authenticated, service_role;
grant select on public.crm_access_log to service_role;

-- The only way a row is written. Returns what happened to the request:
-- 'stored', or the limit that dropped it. Runs as its owner so the caller
-- needs no write grant on the table. Writers take turns (a transaction
-- lock held for one short statement) so two requests at the same moment
-- cannot both slip under a limit.
create or replace function public.log_crm_access(
  p_path text, p_method text, p_outcome text, p_kind text, p_session text, p_client text, p_ua text
) returns text language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_path text := left(coalesce(nullif(p_path, ''), '/'), 120);
  v_method text := left(coalesce(nullif(p_method, ''), 'GET'), 8);
  v_session text := case when p_outcome = 'allowed' then left(nullif(p_session, ''), 16) end;
  v_client text := left(coalesce(nullif(p_client, ''), 'none'), 16);
  v_refused_day int; v_refused_minute int; v_refused_client int; v_allowed_day int;
begin
  perform pg_advisory_xact_lock(hashtext('public.crm_access_log'));
  select count(*) filter (where outcome <> 'allowed'),
         count(*) filter (where outcome <> 'allowed' and at >= now() - interval '1 minute'),
         count(*) filter (where outcome <> 'allowed' and client = v_client),
         count(*) filter (where outcome = 'allowed')
    into v_refused_day, v_refused_minute, v_refused_client, v_allowed_day
    from public.crm_access_log where at >= now() - interval '24 hours';
  if p_outcome = 'allowed' then
    if exists (select 1 from public.crm_access_log where at >= now() - interval '1 minute' and session = v_session
               and case when p_kind = 'prefetch' then kind = 'prefetch' else kind <> 'prefetch' and path = v_path and method = v_method end) then
      return 'repeat';
    end if;
    if v_allowed_day >= 500 and exists (select 1 from public.crm_access_log where at >= now() - interval '24 hours' and session = v_session) then
      return 'day_cap';
    end if;
  else
    if v_refused_minute >= 30 then return 'minute_cap'; end if;
    if v_refused_client >= 100 then return 'client_cap'; end if;
    if v_refused_day >= 300 then return 'day_cap'; end if;
  end if;
  insert into public.crm_access_log (path, method, outcome, kind, session, client, ua)
    values (v_path, v_method, p_outcome, p_kind, v_session, v_client, left(coalesce(p_ua, ''), 60));
  delete from public.crm_access_log where id in (
    select id from public.crm_access_log where at < now() - interval '90 days' order by at limit 200);
  delete from public.crm_access_log where id in (
    select id from public.crm_access_log where outcome = 'allowed' and at < now() - interval '30 days' order by at limit 200);
  return 'stored';
end $$;
revoke all on function public.log_crm_access(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.log_crm_access(text, text, text, text, text, text, text) to service_role;

-- What the Data health card shows, worked out here in one call so the page
-- never pages through rows. Seven days of refusals is at most 2,100 rows.
-- A sign-in is the first request seen from a session (a session lasts 12
-- hours and each sign-in makes a new one).
create or replace function public.crm_access_summary()
returns jsonb language sql stable security invoker set search_path = pg_catalog as $$
  with refused as (
    select at, path, client, ua from public.crm_access_log where at >= now() - interval '7 days' and outcome <> 'allowed'
  ), sessions as (
    select session, min(at) as first_at from public.crm_access_log
    where at >= now() - interval '30 days' and outcome = 'allowed' group by session order by min(at) desc limit 5
  )
  select jsonb_build_object(
    'since', (select min(at) from public.crm_access_log),
    'refused_24h', (select count(*) from refused where at >= now() - interval '24 hours'),
    'refused_7d', (select count(*) from refused),
    'clients_24h', (select count(distinct (client, ua)) from refused where at >= now() - interval '24 hours'),
    'clients_7d', (select count(distinct (client, ua)) from refused),
    'last_refused_at', (select max(at) from refused),
    'top_paths', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'n', n) order by n desc, path)
      from (select path, count(*) as n from refused group by path order by count(*) desc, path limit 5) t), '[]'::jsonb),
    'sign_ins', coalesce((select jsonb_agg(first_at order by first_at desc) from sessions), '[]'::jsonb),
    'signed_in_clients_7d', (select count(distinct (client, ua)) from public.crm_access_log where at >= now() - interval '7 days' and outcome = 'allowed'),
    'refused_day_cap', 300
  );
$$;
revoke all on function public.crm_access_summary() from public, anon, authenticated;
grant execute on function public.crm_access_summary() to service_role;

notify pgrst, 'reload schema';
