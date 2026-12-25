-- Video to lead tracking: which short video an enquiry came from.
-- Additive only. Nothing here messages anyone or changes how posts are ranked.
--
-- A keyword comment reply carries a short code for the POST it was left on
-- (falco.llc/guides?v=3fa9c2). The site remembers the code for the visit and
-- sends it with a form the visitor chooses to submit. The code is resolved to
-- a post id on the server and only the post id is stored:
--
--   homeowner_requests.social_post_id   the post a seller request came from
--   general_inquiries.social_post_id    the same for agent signups,
--                                       professional files and inquiries
--   social_video_visits                 one row per post per day with a
--                                       count, so visits never grow the
--                                       table by more than a row a day a post
--   bump_social_video_visit(post)       adds 1 to today's row (Central day)
--
-- social_post_id has no foreign key: it is a label for a report, and a
-- removed post must never block or rewrite a homeowner's request. The partial
-- indexes cover only rows that came from a video, so they stay tiny and the
-- per-video report never scans either table.
--
-- Service role only, like the other social tables (RLS on, no policies, no
-- grants to anon/authenticated). The site saves without the column when this
-- migration is not applied yet, and the CRM says the numbers are not
-- available yet.
--
-- Re-runnable. Rollback:
--   drop function if exists public.bump_social_video_visit(uuid);
--   drop table if exists public.social_video_visits;
--   drop index if exists public.homeowner_requests_social_post_idx;
--   drop index if exists public.general_inquiries_social_post_idx;
--   alter table public.homeowner_requests drop column if exists social_post_id;
--   alter table public.general_inquiries drop column if exists social_post_id;

alter table public.homeowner_requests add column if not exists social_post_id uuid;
alter table public.general_inquiries add column if not exists social_post_id uuid;

create index if not exists homeowner_requests_social_post_idx on public.homeowner_requests (submitted_at desc)
  where social_post_id is not null;
create index if not exists general_inquiries_social_post_idx on public.general_inquiries (submitted_at desc)
  where social_post_id is not null;

create table if not exists public.social_video_visits (
  post_id uuid not null,
  day date not null,
  visits integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (post_id, day)
);

alter table public.social_video_visits enable row level security;
revoke all on public.social_video_visits from public, anon, authenticated;
grant select, insert, update on public.social_video_visits to service_role;

create or replace function public.bump_social_video_visit(p_post uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.social_video_visits (post_id, day, visits)
  values (p_post, (now() at time zone 'America/Chicago')::date, 1)
  on conflict (post_id, day)
  do update set visits = public.social_video_visits.visits + 1, updated_at = now();
$$;

revoke all on function public.bump_social_video_visit(uuid) from public, anon, authenticated;
grant execute on function public.bump_social_video_visit(uuid) to service_role;
