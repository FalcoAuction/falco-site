-- CRM calls list (/crm/calls). Additive only.
--
-- inbox_kind + inbox_id: which CRM inbox record (site-form contact) a call
-- placed from the inbox was made to, so the calls list can link back to it.
-- Calls placed before this migration, and inbound callers, leave them null.
-- The site writes them only when the columns exist (it retries the insert
-- without them otherwise), so applying this is safe at any time.
--
-- Indexes: the list reads newest first, paged, optionally only the calls
-- flagged needs review.

alter table public.crm_calls add column if not exists inbox_kind text
  check (inbox_kind is null or inbox_kind in ('homeowner', 'buyer', 'partner', 'inquiry'));
alter table public.crm_calls add column if not exists inbox_id text;

create index if not exists crm_calls_created_idx on public.crm_calls (created_at desc);
create index if not exists crm_calls_needs_review_idx on public.crm_calls (created_at desc)
  where ai_status = 'needs_review';
