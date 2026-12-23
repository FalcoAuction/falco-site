-- Partner desk: an auction firm opens a private page, sees the leads routed
-- to it with a response window, and accepts or passes with a reason.
--
-- Additive only. Three nullable columns on lead_partner_routings and two
-- small tables. Every firm starts OFF: partner_desk_firms has no rows here,
-- and a missing row reads as off. Only /crm/firms/<slug> turns one on.
--
-- Answers go into the outcome columns that already exist, so the CRM shows
-- them where it always has. pass_reason is the short-list reason beside them.
-- A window that lapses changes nothing in these rows.
--
-- partner_desk_links holds the SHA-256 of each private link, never the link.
-- firm_slug is a slug from src/lib/auction-firms (in code, so no foreign key).
--
-- Service role only, like lead_partner_routings.
--
-- Re-runnable. Rollback:
--   drop table if exists public.partner_desk_links;
--   drop table if exists public.partner_desk_firms;
--   drop index if exists public.lead_partner_routings_firm_idx;
--   alter table public.lead_partner_routings
--     drop column if exists pass_reason, drop column if exists respond_by, drop column if exists respond_hours;

alter table public.lead_partner_routings
  add column if not exists respond_hours smallint check (respond_hours between 1 and 336),
  add column if not exists respond_by timestamptz,
  add column if not exists pass_reason text check (pass_reason in
    ('area', 'property_type', 'value', 'equity', 'timing', 'condition', 'capacity', 'other'));

create index if not exists lead_partner_routings_firm_idx on public.lead_partner_routings (firm_slug, routed_at desc);

create table if not exists public.partner_desk_firms (
  firm_slug text primary key check (length(firm_slug) between 1 and 80),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text not null
);

create table if not exists public.partner_desk_links (
  id uuid primary key,
  firm_slug text not null check (length(firm_slug) between 1 and 80),
  label text not null default '' check (length(label) <= 60),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  last_opened_at timestamptz,
  revoked_at timestamptz
);
create index if not exists partner_desk_links_firm_idx on public.partner_desk_links (firm_slug, created_at desc);

alter table public.partner_desk_firms enable row level security;
alter table public.partner_desk_links enable row level security;
revoke all on public.partner_desk_firms, public.partner_desk_links from public, anon, authenticated;
grant select, insert, update on public.partner_desk_firms, public.partner_desk_links to service_role;

notify pgrst, 'reload schema';
