-- Daily growth loop for the social videos (Patrick, 12/10): metrics decide
-- what posts next and in what order, and suggest the next videos to make.
-- Additive only.
--
--   social_posts.video_id     the falco-shorts spec id the post came from
--   social_posts.video_tags   its style tags (format, topics, hook style,
--                             length, voice, concept), written when queued,
--                             plus "pinned": true when its time was set by hand
--   social_growth_reports     one row per day: the scores and reorder from
--                             /api/cron/social-growth, then the suggested
--                             videos written back by the Claude routine

alter table public.social_posts add column if not exists video_id text;
alter table public.social_posts add column if not exists video_tags jsonb;

create table if not exists public.social_growth_reports (
  day date primary key,
  report jsonb not null default '{}'::jsonb,
  suggestions text,
  suggested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.social_growth_reports enable row level security;
revoke all on public.social_growth_reports from public, anon, authenticated;
grant select, insert, update on public.social_growth_reports to service_role;
