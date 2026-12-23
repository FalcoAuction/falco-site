-- Local fixture only. Use an isolated database with the site functions installed.
begin;
do $test$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
begin
  insert into public.homeowner_requests_staging
    (id,pipeline_lead_key,bot_source,distress_type,trustee_sale_date,phone_metadata,staging_status,staged_at,property_address)
    values (a,a::text,'mackie_wolf_trustee','TRUSTEE_NOTICE',date '2026-12-03',null,'pending',now(),'100 TEST ST, TEST TN 37000'),
           (b,b::text,'shelby_tax_sale','TAX_LIEN',date '2026-12-03',null,'pending',now(),'200 TEST ST, TEST TN 37000');
  update public.homeowner_requests_staging set trustee_sale_date = date '2027-01-07',
    phone_metadata = '{"notice_tracking":{"last_seen_by":"mackie_wolf_trustee"}}' where id in (a,b);
  assert (select count(*)=1 from public.sale_date_events where staging_id in (a,b)), 'one event, and none for a tax sale';
  assert (select kind='moved' and old_date=date '2026-12-03' and new_date=date '2027-01-07' and source='mackie_wolf_trustee'
          from public.sale_date_events where staging_id=a);
  -- The same date again, a date cleared, a date added back and the same move repeated add nothing.
  update public.homeowner_requests_staging set trustee_sale_date = date '2027-01-07' where id=a;
  update public.homeowner_requests_staging set trustee_sale_date = null where id=a;
  update public.homeowner_requests_staging set trustee_sale_date = date '2026-12-03' where id=a;
  update public.homeowner_requests_staging set trustee_sale_date = date '2027-01-07' where id=a;
  assert (select count(*)=1 from public.sale_date_events where staging_id=a);
end $test$;
rollback;
