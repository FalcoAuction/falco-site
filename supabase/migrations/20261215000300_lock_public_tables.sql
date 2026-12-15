-- Close public access to three tables that were left open: row-level
-- security was off and anon/authenticated held every privilege, so the
-- public anon key could read, change or delete them. sms_consents is the
-- record of what each person agreed to when opting in to texts.
--
-- Same shape as 20260506_enable_rls_close_public_access.sql: RLS on, no
-- policies, nothing for anon or authenticated. Every reader and writer (the
-- site's supabaseAdmin and the bots' _supabase) uses the service role, which
-- bypasses RLS, so no application code changes.
--
-- Re-runnable. Rollback: disable row level security on the table and grant
-- the privileges back (not recommended).

alter table public.sms_consents enable row level security;
alter table public.sms_outreach_state enable row level security;
alter table public.bot_run_health enable row level security;

revoke all on public.sms_consents from public, anon, authenticated;
revoke all on public.sms_outreach_state from public, anon, authenticated;
revoke all on public.bot_run_health from public, anon, authenticated;

grant all on public.sms_consents to service_role;
grant all on public.sms_outreach_state to service_role;
grant all on public.bot_run_health to service_role;
