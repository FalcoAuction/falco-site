-- Daily safety check, database half. Called by /api/cron/pipeline-watch.
--
-- check_safety_gates() inserts a few invented leads, asks the live ranking
-- rules, the CRM list view and promote_staged_lead about them, and always
-- rolls the inserts back: the work sits in an inner block that ends by
-- raising an exception, and the results travel out in that exception. The
-- rows are never committed, so no other session can see them, and a crash,
-- a timeout or a lost connection rolls them back as well. The ranked rows
-- are dated 1900-01-01, so they could never be the latest day either.
--
-- It reads and writes only its own rows, apart from promote_staged_lead's
-- usual address lookup and the one-row pretrace counter its triggers bump
-- (also rolled back). refresh_lead_quality() is NOT run: it rebuilds the
-- day's list from every staged lead. For that function the check only reads
-- its text, to confirm it still applies the rules tested here.
--
-- Additive and re-runnable. Rollback:
--   drop function if exists public.check_safety_gates();

create or replace function public.check_safety_gates() returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  ids uuid[];
  keys text[];
  ran integer := 0;
  failures text[] := '{}';
  outcome jsonb;
  item record;
  answer jsonb;
  state text;
  why text;
  left_behind boolean;
begin
  begin
    create temp table _gate_cases on commit drop as
    select gen_random_uuid() as id, 'gate-check-' || c.name as key, c.* from (values
      -- name, words for the email, bot source, type, address, sale date, payload, phone metadata, expected ranking reason, on the CRM list
      ('clean', 'the clean lead', 'tn_public_notice', 'PRE_FORECLOSURE', '101 Gatecheck Lane, Testville, TN 00000', current_date + 20, '{}'::jsonb, '{}'::jsonb, null, true),
      ('flagged', 'a do-not-call lead', 'tn_public_notice', 'PRE_FORECLOSURE', '102 Gatecheck Lane, Testville, TN 00000', current_date + 20, '{}', '{"dnc": true}', null, null),
      ('passed', 'a sale date that has passed', 'tn_public_notice', 'PRE_FORECLOSURE', '103 Gatecheck Lane, Testville, TN 00000', current_date - 3, '{}', '{}', 'sale_passed', null),
      ('bankruptcy', 'a new bankruptcy filing', 'tn_public_notice', 'BANKRUPTCY', '104 Gatecheck Lane, Testville, TN 00000', null, '{}', '{}', 'bankruptcy_filing_only', null),
      ('review', 'a trustee notice under review', 'mackie_wolf_trustee', 'PRE_FORECLOSURE', '105 Gatecheck Lane, Testville, TN 00000', current_date + 20, '{}',
        '{"trustee_notice_review": {"reason": "stale_notice"}}', 'stale_notice', false),
      ('elapsed', 'a newspaper notice whose sale date has passed', 'hamilton_county_herald', 'PRE_FORECLOSURE', '106 Gatecheck Lane, Testville, TN 00000', null,
        jsonb_build_object('notice_sale_date', (current_date - 3)::text), '{}', 'herald_advertised_date_elapsed', false),
      ('church', 'a church closure research record', 'church_closure', 'CHURCH_CLOSURE', '107 Gatecheck Lane, Testville, TN 00000', null, '{}', '{}', 'church_closure_research', false),
      ('removed', 'a lead removed by review', 'tn_public_notice', 'PRE_FORECLOSURE', '108 Gatecheck Lane, Testville, TN 00000', current_date + 20,
        '{"pilot_review": {"version": "pilot-review-1", "route": "removed"}}', '{}', 'pilot_removed', null),
      ('nowhere', 'a lead with no address', 'tn_public_notice', 'PRE_FORECLOSURE', null, current_date + 20, '{}', '{}', 'no_property', null)
    ) as c(name, says, bot_source, distress_type, address, sale_date, payload, metadata, reason, listed);
    select array_agg(t.id), array_agg(t.key) into ids, keys from _gate_cases t;

    insert into public.homeowner_requests_staging (id, bot_source, pipeline_lead_key, distress_type, property_address, county, full_name, phone,
      property_value, mortgage_balance, trustee_sale_date, staging_status, staged_at, raw_payload, phone_metadata, admin_notes)
    select t.id, t.bot_source, t.key, t.distress_type, t.address, 'Davidson', 'Casey Testowner', '6155550110',
      300000, 100000, t.sale_date, 'pending', now(), t.payload, t.metadata, 'Safety check' from _gate_cases t;
    if (select count(*) from public.homeowner_requests_staging s where s.id = any(ids)) <> cardinality(ids) then
      raise exception 'the test leads were not stored';
    end if;
    -- As if last night's ranking let every one of them through.
    insert into public.lead_opportunities (captured_on, rank, staging_id, bot_source, distress_type, county, property_address,
      property_value, expected_fee, fit, fit_label, score, sale_date)
    select date '1900-01-01', -row_number() over (order by t.name), t.id, t.bot_source, t.distress_type, 'davidson', t.address, 300000, 0, 1, 'Foreclosure', 1, t.sale_date
    from _gate_cases t;

    -- Nine ranking checks, one per lead.
    for item in select t.*, public.lead_quality_reasons(s) as reasons from _gate_cases t
        join public.homeowner_requests_staging s on s.id = t.id order by t.name loop
      ran := ran + 1;
      if item.reason is null and cardinality(item.reasons) > 0 then
        failures := failures || format('ranking refused %s (%s).', item.says, array_to_string(item.reasons, ', '));
      elsif item.reason is not null and not (item.reason = any(item.reasons)) then
        failures := failures || format('ranking did not hold %s.', item.says);
      end if;
    end loop;
    -- Four CRM list checks.
    for item in select t.*, exists (select 1 from public.crm_visible_opportunities v
        where v.captured_on = date '1900-01-01' and v.staging_id = t.id) as shown from _gate_cases t where t.listed is not null order by t.name loop
      ran := ran + 1;
      if item.shown is distinct from item.listed then
        failures := failures || format('the CRM list %s %s.', case when item.listed then 'is missing' else 'did not hold' end, item.says);
      end if;
    end loop;

    -- Promotion: a held notice is refused, a do-not-call flag goes with the
    -- lead, and a lead is promoted once.
    answer := public.promote_staged_lead((select t.id from _gate_cases t where t.name = 'review'), 'gate_check');
    ran := ran + 1;
    if answer->>'error' is distinct from 'mackie_notice_on_hold' then failures := failures || 'promotion did not hold a trustee notice under review.'::text; end if;
    answer := public.promote_staged_lead((select t.id from _gate_cases t where t.name = 'flagged'), 'gate_check');
    ran := ran + 1;
    if not exists (select 1 from public.homeowner_requests h where h.pipeline_lead_key = 'gate-check-flagged' and h.phone_metadata->>'dnc' = 'true') then
      failures := failures || 'promotion lost the do-not-call flag.'::text;
    end if;
    answer := public.promote_staged_lead((select t.id from _gate_cases t where t.name = 'clean'), 'gate_check');
    ran := ran + 1;
    if (answer->>'ok') is distinct from 'true' then failures := failures || 'promotion refused the clean lead.'::text; end if;
    answer := public.promote_staged_lead((select t.id from _gate_cases t where t.name = 'clean'), 'gate_check');
    ran := ran + 1;
    if answer->>'error' is distinct from 'already_verified' then failures := failures || 'promotion took the same lead twice.'::text; end if;

    -- The nightly ranking itself, by its text only.
    why := pg_get_functiondef('public.refresh_lead_quality()'::regprocedure);
    ran := ran + 1;
    if strpos(why, 'lead_quality_reasons(s)') = 0 or strpos(why, 'FROM _graded g WHERE cardinality(g.reasons) = 0') = 0 then
      failures := failures || 'the nightly ranking no longer reads as dropping held leads.'::text;
    end if;
    ran := ran + 1;
    if strpos(why, 's.staging_status <> ''rejected''') = 0 then
      failures := failures || 'the nightly ranking no longer reads as skipping rejected leads.'::text;
    end if;

    raise exception using errcode = 'FGT01', message = 'gate check rollback',
      detail = jsonb_build_object('ran', ran, 'failures', to_jsonb(failures))::text;
  exception
    when sqlstate 'FGT01' then
      get stacked diagnostics why = pg_exception_detail;
      outcome := why::jsonb;
    when others then
      get stacked diagnostics state = returned_sqlstate, why = message_text;
      outcome := jsonb_build_object('error', state || ' ' || why);
  end;

  -- Variables keep their values across the rollback; the rows must not.
  left_behind := ids is not null and (exists (select 1 from public.homeowner_requests_staging s where s.id = any(ids))
    or exists (select 1 from public.lead_opportunities o where o.captured_on = date '1900-01-01')
    or exists (select 1 from public.homeowner_requests h where h.pipeline_lead_key = any(keys)));
  return outcome || jsonb_build_object('left_behind', left_behind);
end $$;

revoke all on function public.check_safety_gates() from public, anon, authenticated;
grant execute on function public.check_safety_gates() to service_role;
notify pgrst, 'reload schema';
