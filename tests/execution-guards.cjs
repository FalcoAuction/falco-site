// Native PostgreSQL concurrency/permissions regression. No remote credentials.
const {Client}=require(process.argv[3]);
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict'), {randomUUID}=require('node:crypto');
const port=Number(process.argv[2]); assert(port>=1024 && port<=65535);
const config={host:'127.0.0.1',port,user:'postgres',database:'postgres'};
const c=new Client(config); let checks=0;
const ok=(value)=>{assert(value);checks++};
const migration=(name)=>fs.readFileSync(path.join(__dirname,'../supabase/migrations',name),'utf8');
async function concurrent(sql,args){return Promise.all(args.map(async values=>{
 const x=new Client(config);await x.connect();try{await x.query('set role service_role');return (await x.query(sql,values)).rows[0].r}finally{await x.end()}
}))}
(async()=>{
 await c.connect();
 await c.query('create role anon; create role authenticated; create role service_role bypassrls;');
 await c.query(migration('20261112_outreach.sql'));
 await c.query(migration('20261117000200_outreach_signal_drafts.sql'));
 await c.query(migration('20261201000400_durable_execution_guards.sql'));
 await c.query(`create table homeowner_requests_staging(id uuid primary key default gen_random_uuid(), pipeline_lead_key text,
  staging_status text default 'pending',raw_payload jsonb,pretrace_generation bigint default 0,phone text,email text,
  property_address text,owner_name_records text,full_name text);
  create table homeowner_requests(pipeline_lead_key text,phone text,email text,last_contacted_at timestamptz,skiptrace_fetched_at timestamptz,
  property_address text,owner_name_records text,full_name text);
  create table pretrace_context_state(singleton boolean primary key,generation bigint);
  insert into pretrace_context_state values (true,0);`);
 await c.query(migration('20261201000500_paid_trace_eligibility.sql'));
 const controls=(await c.query('select * from automation_controls order by name')).rows;
 ok(controls.length===2 && controls.every(r=>r.enabled===false));
 await c.query('set role service_role');
 const claimSQL='select claim_sms_webhook($1,$2) r', rateSQL='select consume_request_limit($1,$2,$3) r';
 const reserveSQL='select reserve_outreach_send($1,$2,$3,$4) r';
 const smsBudgetSQL='select reserve_outbound_attempt($1,$2,$3) r';
 const sid='SM'+'a'.repeat(32), digest='c'.repeat(64);
 ok((await c.query(claimSQL,[sid,digest])).rows[0].r.reason==='outreach_disabled');
 ok((await c.query(reserveSQL,[null,null,'nobody@example.test',null])).rows[0].r.reason==='outreach_disabled');
 ok((await c.query(smsBudgetSQL,['sms',randomUUID(),2])).rows[0].r.reason==='outreach_disabled');
 let denied=false;try{await c.query("update automation_controls set enabled=true")}catch(e){denied=e.code==='42501'}ok(denied);
 const rates=await concurrent(rateSQL,Array.from({length:8},()=>['a'.repeat(64),3,600]));
 ok(rates.filter(r=>r.allowed).length===3);ok(rates.every(r=>r.retry_after>0));
 await c.query('reset role');
 await c.query("update request_rate_buckets set expires_at=now()-interval '1 second'");
 ok((await c.query(rateSQL,['a'.repeat(64),3,600])).rows[0].r.allowed);
 await c.query("update automation_controls set enabled=true where name='outreach'");
 const smsKeys=Array.from({length:8},()=>randomUUID());
 const smsBudgets=await concurrent(smsBudgetSQL,smsKeys.map(key=>['sms',key,2]));
 ok(smsBudgets.filter(r=>r.ok).length===2);ok(smsBudgets.filter(r=>r.reason==='daily_cap').length===6);
 const reservedKey=smsKeys[smsBudgets.findIndex(r=>r.ok)];
 ok(!(await c.query(smsBudgetSQL,['sms',reservedKey,3])).rows[0].r.ok);
 ok((await c.query('select count(*)::int n from outbound_attempts')).rows[0].n===2);
 const claims=await concurrent(claimSQL,Array.from({length:8},()=>[sid,digest]));
 ok(claims.filter(r=>r.ok).length===1);ok(claims.filter(r=>r.reason==='duplicate').length===7);
 ok((await c.query(claimSQL,[sid,'d'.repeat(64)])).rows[0].r.reason==='payload_conflict');
 ok((await c.query('select count(*)::int n from sms_webhook_claims')).rows[0].n===1);
 const campaigns=(await c.query("insert into outreach_campaigns(slug,name,audience_kind,body_text,status,daily_cap) values ('cap-test','test','attorney','test','active',2),('cap-other','test','attorney','test','active',10) returning id")).rows;
 const contacts=(await c.query("insert into outreach_contacts(kind,person_name,email) select 'attorney','Test','recipient-'||n||'@example.test' from generate_series(1,12) n returning id,email")).rows;
 const reservations=await concurrent(reserveSQL,contacts.slice(0,8).map(r=>[campaigns[0].id,r.id,r.email,null]));
 ok(reservations.filter(r=>r.ok).length===2);ok(reservations.filter(r=>r.reason==='daily_cap').length===6);
 ok((await c.query('select count(*)::int n from outreach_sends where campaign_id=$1',[campaigns[0].id])).rows[0].n===2);
 // Failed/ambiguous attempts continue to consume the budget, not retry endlessly.
 await c.query("update outreach_sends set status='failed' where campaign_id=$1",[campaigns[0].id]);
 ok((await c.query(reserveSQL,[campaigns[0].id,contacts[8].id,contacts[8].email,null])).rows[0].r.reason==='daily_cap');
 await c.query("insert into outreach_suppressions(email,reason) values ($1,'manual')",[contacts[8].email]);
 ok((await c.query(reserveSQL,[campaigns[1].id,contacts[8].id,contacts[8].email,null])).rows[0].r.reason==='suppressed');
 ok((await c.query(reserveSQL,[campaigns[1].id,contacts[9].id,contacts[8].email,null])).rows[0].r.reason==='contact_changed');
 const used=(await c.query('select contact_id,to_email from outreach_sends limit 1')).rows[0];
 ok((await c.query(reserveSQL,[campaigns[1].id,used.contact_id,used.to_email,null])).rows[0].r.reason==='recipient_cooldown');
 const draft=(await c.query("insert into outreach_drafts(signal,staging_id,recipient_key,recipient_name,contact_id,to_email,subject,body_text,status) values ('probate_notice',gen_random_uuid(),'test','Test',$1,$2,'Test','Test','draft') returning id",[contacts[10].id,contacts[10].email])).rows[0];
 const signal=(await c.query("update outreach_campaigns set status='active' where slug='estate-attorney-signal' returning id")).rows[0];
 ok((await c.query(reserveSQL,[signal.id,contacts[10].id,contacts[10].email,draft.id])).rows[0].r.reason==='draft_changed');
 await c.query("update outreach_drafts set status='approved' where id=$1",[draft.id]);
 const draftReservation=(await c.query(reserveSQL,[signal.id,contacts[10].id,contacts[10].email,draft.id])).rows[0].r;
 ok(draftReservation.ok);ok(draftReservation.reserved_subject==='Test' && draftReservation.reserved_body_text==='Test');
 ok((await c.query('select send_id from outreach_drafts where id=$1',[draft.id])).rows[0].send_id===draftReservation.id);
 ok(!(await c.query(reserveSQL,[signal.id,contacts[10].id,contacts[10].email,draft.id])).rows[0].r.ok);
 await c.query("update outreach_campaigns set status='paused' where id=$1",[campaigns[1].id]);
 ok((await c.query(reserveSQL,[campaigns[1].id,contacts[11].id,contacts[11].email,null])).rows[0].r.reason==='campaign_inactive');
 const paidSQL='select paid_trace_eligibility($1) r';
 ok((await c.query(paidSQL,['pilot-key'])).rows[0].r.reason==='paid_data_disabled');
 await c.query("update automation_controls set enabled=true where name='paid_data'");
 ok(!(await c.query(paidSQL,['missing'])).rows[0].r.ok);
 const card={route:'first_trace_review',owner_group_key:'owner',property_key:'parcel'};
 const days=(await c.query("select (now() at time zone 'UTC')::date::text today, ((now() at time zone 'UTC')::date+1)::text tomorrow")).rows[0];
 const pretrace={version:'pretrace-check-2',queue:'trace_now',review_snapshot:card,context_generation:0,checked_on:days.today,recheck_on:days.tomorrow};
 const raw={pilot_review:card,pretrace_check:pretrace};
 const staged=(await c.query("insert into homeowner_requests_staging(pipeline_lead_key,raw_payload,property_address,full_name) values ('pilot-key',$1,'1 Test St','Test Owner') returning id",[raw])).rows[0];
 ok((await c.query(paidSQL,['pilot-key'])).rows[0].r.ok);
 for(const patch of [{queue:'verify_first'},{version:'old'},{context_generation:1},{checked_on:days.tomorrow},{recheck_on:days.today},{recheck_on:'invalid'}, {review_snapshot:{...card,property_key:'other'}},{deadline:days.today}]){
  await c.query('update homeowner_requests_staging set raw_payload=$1 where id=$2',[{...raw,pretrace_check:{...pretrace,...patch}},staged.id]);
  ok(!(await c.query(paidSQL,['pilot-key'])).rows[0].r.ok);
 }
 await c.query('update homeowner_requests_staging set raw_payload=$1,phone=$2 where id=$3',[raw,'+16155550123',staged.id]);
 ok((await c.query(paidSQL,['pilot-key'])).rows[0].r.reason==='existing_contact');
 await c.query("update homeowner_requests_staging set phone=null,staging_status='rejected' where id=$1",[staged.id]);
 ok(!(await c.query(paidSQL,['pilot-key'])).rows[0].r.ok);
 await c.query("update homeowner_requests_staging set staging_status='pending' where id=$1",[staged.id]);
 await c.query("insert into homeowner_requests(pipeline_lead_key,property_address,full_name) values ('pilot-key','other address','Test Owner')");
 ok((await c.query(paidSQL,['pilot-key'])).rows[0].r.reason==='live_property_mismatch');
 await c.query("update homeowner_requests set property_address='1 Test St',full_name='Other Owner'");
 ok((await c.query(paidSQL,['pilot-key'])).rows[0].r.reason==='live_owner_mismatch');
 await c.query("update homeowner_requests set full_name='Test Owner',email='existing@example.test'");
 ok((await c.query(paidSQL,['pilot-key'])).rows[0].r.reason==='existing_live_contact_or_lookup');
 await c.query("insert into homeowner_requests_staging(pipeline_lead_key,raw_payload) values ('pilot-key',$1)",[raw]);
 ok((await c.query(paidSQL,['pilot-key'])).rows[0].r.reason==='missing_or_ambiguous_staging');
 for(const role of ['anon','authenticated']){
  await c.query('set role '+role);
  for(const [sql,values] of [[rateSQL,['b'.repeat(64),2,600]],[claimSQL,[sid,digest]],[reserveSQL,[null,null,'x@example.test',null]],[smsBudgetSQL,['sms',randomUUID(),2]],[paidSQL,['pilot-key']],['select * from automation_controls',[]],['select * from request_rate_buckets',[]],['select * from sms_webhook_claims',[]],['select * from outbound_attempts',[]]]){
   let forbidden=false;try{await c.query(sql,values)}catch(e){forbidden=e.code==='42501'}ok(forbidden);
  }
  await c.query('reset role');
 }
 console.log('PASS '+checks+' native assertions: concurrency, rate windows, webhook replay, daily budgets, draft state, suppression, default-off controls, ACL/RLS.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>c.end());
