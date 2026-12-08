-- Social (Meta) publishing and engagement for the FALCO Instagram account and
-- Facebook Page. Additive only. Three small tables and one storage bucket.
--
--   social_posts         the publishing queue: one row per post, with the
--                        result per platform so a retry never double posts.
--   social_interactions  comments and DMs that came in, the drafted reply and
--                        what was sent. external_id is unique, so a webhook
--                        retry or a poll of the same comment writes one row.
--   social_metrics       one row per subject, platform and day (jsonb), so
--                        the table stays tiny on the Nano database.
--
-- Service role only, like the other CRM tables (RLS on, no policies, no
-- grants to anon/authenticated). The site reads and writes through
-- supabaseAdmin behind the CRM session, the cron secret and the
-- signature-verified Meta webhook.

create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  media_type text not null check (media_type in ('image', 'video')),
  media_url text not null,
  storage_path text,
  caption text not null default '',
  to_instagram boolean not null default true,
  to_facebook boolean not null default true,
  is_ai_generated boolean not null default false,
  scheduled_at timestamptz not null default now(),
  status text not null default 'scheduled'
    check (status in ('scheduled', 'publishing', 'published', 'failed', 'canceled')),
  ig_container_id text,
  ig_media_id text,
  fb_post_id text,
  attempts integer not null default 0,
  error text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists social_posts_due_idx on public.social_posts (scheduled_at)
  where status in ('scheduled', 'publishing');
create index if not exists social_posts_published_idx on public.social_posts (published_at desc)
  where status = 'published';

create table if not exists public.social_interactions (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('instagram', 'facebook')),
  kind text not null check (kind in ('comment', 'dm')),
  external_id text not null unique,
  parent_id text,
  from_id text,
  from_name text,
  body text not null default '',
  received_at timestamptz not null default now(),
  status text not null default 'new'
    check (status in ('new', 'needs_review', 'auto_replied', 'replied', 'ignored', 'failed')),
  triage text,
  draft_reply text,
  sent_reply text,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists social_interactions_queue_idx on public.social_interactions (received_at desc)
  where status in ('new', 'needs_review', 'failed');

create table if not exists public.social_metrics (
  subject text not null,
  platform text not null check (platform in ('instagram', 'facebook')),
  day date not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (subject, platform, day)
);

alter table public.social_posts enable row level security;
alter table public.social_interactions enable row level security;
alter table public.social_metrics enable row level security;
revoke all on public.social_posts, public.social_interactions, public.social_metrics from public, anon, authenticated;
grant select, insert, update on public.social_posts, public.social_interactions, public.social_metrics to service_role;

-- Meta fetches media from a public URL, so this bucket is public. Files are
-- removed after a post is published everywhere it was meant to go.
insert into storage.buckets (id, name, public)
values ('social-media', 'social-media', true)
on conflict (id) do nothing;
