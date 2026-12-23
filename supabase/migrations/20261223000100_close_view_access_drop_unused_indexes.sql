-- 1. Two views were readable with the public anon key. A view runs with its
--    owner's rights unless security_invoker is set, so row security on the
--    tables underneath did not apply: lead_field_provenance_latest returned
--    owner names, phone numbers and mortgage figures, junk_fallback_phones
--    returned phone numbers. Both are read only through the service role.
-- 2. FALCO's older tables still grant every privilege to anon and
--    authenticated. Row security blocks those roles today; removing the
--    grants means one missing policy cannot expose a table again. The two
--    kestrel_ tables belong to another project that inserts as anon and are
--    left alone.
-- 3. Three GIN indexes (82 MB of a 411 MB database, 500 MB limit) have never
--    been scanned, and each is rewritten on every enrichment update.
--
-- Re-runnable. Rollback for 3: create index ... using gin (<column>).

alter view public.lead_field_provenance_latest set (security_invoker = true);
alter view public.junk_fallback_phones set (security_invoker = true);

do $$
declare
  item text;
begin
  foreach item in array array[
    'lead_field_provenance_latest', 'junk_fallback_phones',
    'buyer_registrations', 'daily_todos', 'dialer_acceptances', 'dialer_activities',
    'dialer_bad_phones', 'dialer_lead_workflow', 'dialer_qualified_leads',
    'general_inquiries', 'homeowner_requests', 'homeowner_requests_staging',
    'lead_field_provenance', 'listing_acceptances', 'outreach_drafts',
    'partner_access_requests', 'partner_approvals', 'partner_inquiries',
    'sms_messages', 'vault_listings'
  ] loop
    if to_regclass('public.' || item) is not null then
      execute format('revoke all on public.%I from public, anon, authenticated', item);
      execute format('grant all on public.%I to service_role', item);
    end if;
  end loop;
end $$;

drop index if exists public.idx_hrs_phone_metadata;
drop index if exists public.idx_hr_phone_line_type;
drop index if exists public.idx_hr_raw_payload;
