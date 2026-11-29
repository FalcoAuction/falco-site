-- CRM calls placed or received through FALCO's Twilio business number, and
-- the AI call log built from each recording. One row per call. Additive only.
--
-- Transcripts, recordings and phone numbers are sensitive: service role only,
-- like the dialer tables (RLS on, no policies, no grants to anon/authenticated).
-- The site reads and writes this table through supabaseAdmin behind the CRM
-- admin session and the signature-verified Twilio webhooks.
--
-- Idempotency: call_sid and recording_sid are unique, and the recording
-- processor claims a row with a conditional update on ai_status, so a Twilio
-- retry of the same callback cannot write a second activity or draft.
-- Recordings are deleted from Twilio 30 days after the call
-- (recording_deleted_at); transcript and summary stay.

create table if not exists public.crm_calls (
  id uuid primary key default gen_random_uuid(),
  call_sid text unique,
  listing_slug text,
  staging_id uuid,
  direction text not null check (direction in ('outbound', 'inbound')),
  to_phone text,
  from_phone text,
  owner_label text,
  call_status text,
  dial_status text,
  duration_seconds integer,
  voicemail boolean not null default false,
  recording_sid text unique,
  recording_duration integer,
  recording_channels integer,
  recording_deleted_at timestamptz,
  transcript text,
  ai_status text not null default 'pending'
    check (ai_status in ('pending', 'processing', 'applied', 'needs_review', 'unmatched', 'undone')),
  ai_result jsonb,
  ai_error text,
  log_note text,
  activity_id text,
  prior_workflow jsonb,
  applied_workflow jsonb,
  sms_draft_id bigint,
  email_draft jsonb,
  dnc_applied boolean not null default false,
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists crm_calls_listing_slug_idx on public.crm_calls (listing_slug, created_at desc);
create index if not exists crm_calls_retention_idx on public.crm_calls (created_at)
  where recording_sid is not null and recording_deleted_at is null;
create index if not exists crm_calls_ai_status_idx on public.crm_calls (ai_status, updated_at)
  where ai_status in ('pending', 'processing');

alter table public.crm_calls enable row level security;
revoke all on public.crm_calls from public, anon, authenticated;
grant select, insert, update on public.crm_calls to service_role;
