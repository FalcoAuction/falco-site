-- promote_staged_lead failed outright for a staged lead with no notes: it
-- wrote the null into homeowner_requests.admin_notes, which is required.
-- Merging into an existing live lead already handled a null.
--
-- The function is edited in place, so everything else in the live copy
-- stays as it is, and the migration stops if the line is not there.
-- The daily safety check's clean lead now has no notes, so this stays covered.
-- The index lets the opt-out check find every record at a house number.
--
-- Re-runnable. Rollback:
--   drop index if exists public.homeowner_requests_staging_address_prefix;
--   (the function: replace coalesce(v_staged.admin_notes, '') with v_staged.admin_notes in its INSERT)

do $$
declare
  body text := pg_get_functiondef('public.promote_staged_lead(uuid,text)'::regprocedure);
  was constant text := 'v_staged.distress_type, v_staged.admin_notes,';
  now_reads constant text := 'v_staged.distress_type, COALESCE(v_staged.admin_notes, ''''),';
begin
  if strpos(body, now_reads) = 0 then
    if strpos(body, was) = 0 then raise exception 'promote_staged_lead does not read as expected'; end if;
    execute replace(body, was, now_reads);
  end if;
  body := pg_get_functiondef('public.check_safety_gates()'::regprocedure);
  if strpos(body, 'then null else ''Safety check''') = 0 then
    if strpos(body, 't.metadata, ''Safety check'' from') = 0 then raise exception 'check_safety_gates does not read as expected'; end if;
    execute replace(body, 't.metadata, ''Safety check'' from', 't.metadata, case when t.name = ''clean'' then null else ''Safety check'' end from');
  end if;
end $$;

create index if not exists homeowner_requests_staging_address_prefix
  on public.homeowner_requests_staging (property_address text_pattern_ops);
