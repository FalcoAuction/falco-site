// Run through held-research-queue.ps1, which creates a fresh loopback-only cluster.
const {Client} = require(process.argv[3]);
const path = require('path');
const fs = require('fs'); const assert = require('assert/strict');
const port=Number(process.argv[2]);
assert(Number.isInteger(port) && port >= 1024 && port <= 65535);
const migration=name=>fs.readFileSync(path.join(__dirname,'../supabase/migrations',name),'utf8');
const config={host:'127.0.0.1',port,user:'postgres',database:'postgres'};
const c=new Client(config), d=new Client(config); let checks=0;
function ok(x){assert(x);checks++;}
(async()=>{await c.connect();await d.connect();
await c.query(`create role anon; create role authenticated; create role service_role;
create table public.homeowner_requests_staging(id uuid primary key default gen_random_uuid(), staging_status text default 'pending', raw_payload jsonb default '{}', phone_metadata jsonb default '{}');
grant select,update on public.homeowner_requests_staging to service_role;`);
await c.query(migration('20261128000300_pretrace_invalidation.sql'));
// Existing trigger uses an owner-only context counter, as it does in production.
await c.query(migration('20261130000300_held_research_queue.sql'));
await c.query(migration('20261201000300_held_research_completion_guard.sql'));
// Additive guard is safe to replay and preserves the original invoker ACL.
await c.query(migration('20261201000300_held_research_completion_guard.sql'));
await c.query(migration('20261207000100_free_research_evidence.sql'));
await c.query(migration('20261207000100_free_research_evidence.sql'));
const ids=(await c.query(`insert into homeowner_requests_staging(raw_payload) select '{"keep":1}' from generate_series(1,5) returning id`)).rows.map(x=>x.id);
await c.query('set role service_role');
const enqueue=async(tasks)=>(await c.query('select enqueue_held_research($1) r',[JSON.stringify(tasks)])).rows[0].r;
const claim=async(n=1)=>(await c.query('select * from claim_held_research($1)',[n])).rows;
const finish=async(t,patch={},gen=0,status='done',token=t.lease_token,result={evidence:'test',commit_outcome:{status:'forged',conflict:null,patched:true}})=>(await c.query('select finish_held_research($1,$2,$3,$4,$5,$6,$7) r',[t.lead_id,token,t.fingerprint,JSON.stringify(result),status,gen,patch])).rows[0].r;
const evidence=async(id)=>(await c.query('select result from held_research_attempts where lead_id=$1 order by id desc limit 1',[id])).rows[0].result;
async function outcome(id,expected){assert.deepEqual((await evidence(id)).commit_outcome,expected);checks++;}
const task=(id,fingerprint='a',priority=10)=>({lead_id:id,fingerprint,lane:'free',priority});
ok((await enqueue(ids.map(id=>task(id)))).inserted===5);
await enqueue([task(ids[0],'a',0)]); let t=(await claim())[0];ok(t.lead_id===ids[0]&&t.attempts===1);
ok((await enqueue([task(ids[0],'b',2)])).deferred===1);
ok(!(await finish(t,{},0,'done',ids[1])).ok);
ok((await finish(t,{pilot_review:{manual:false,route:'research'},cre_review:{source:'test'}})).patched);
await outcome(t.lead_id,{status:'done',conflict:null,patched:true});
ok((await evidence(t.lead_id)).evidence==='test');
ok(!(await finish(t)).ok);
ok((await enqueue([task(ids[0],'a',1)])).updated===1);
ok((await c.query('select status from held_research_tasks where lead_id=$1',[ids[0]])).rows[0].status==='done');
ok((await enqueue([task(ids[0],'b',0)])).reset===1);
t=(await claim())[0];ok(t.attempts===1);
let r=await finish(t,{cre_review:{source:'stale'}},0);ok(r.reason==='generation_conflict'&&r.status==='retry');
await outcome(t.lead_id,{status:'retry',conflict:'generation_conflict',patched:false});
ok((await c.query("select next_attempt_at > clock_timestamp()+interval '23 hours' as delayed from held_research_tasks where lead_id=$1",[t.lead_id])).rows[0].delayed);
ok((await c.query('select raw_payload,pretrace_generation from homeowner_requests_staging where id=$1',[ids[0]])).rows[0].raw_payload.keep===1);
await c.query("update held_research_tasks set next_attempt_at=now()-interval '1 second' where lead_id=$1",[ids[0]]);
t=(await claim())[0];ok(t.attempts===2);
await c.query("update homeowner_requests_staging set raw_payload=raw_payload||'{\"pilot_review\":{\"manual\":\"yes\"}}' where id=$1",[ids[0]]);
let gen=(await c.query('select pretrace_generation from homeowner_requests_staging where id=$1',[ids[0]])).rows[0].pretrace_generation;
r=await finish(t,{pilot_review:{route:'replace'}},gen);ok(r.reason==='manual_review'&&r.status==='retry');
await outcome(t.lead_id,{status:'retry',conflict:'manual_review',patched:false});
await c.query("update held_research_tasks set next_attempt_at=now()-interval '1 second' where lead_id=$1",[ids[0]]);
t=(await claim())[0];ok(t.attempts===3);r=await finish(t,{},gen,'retry');ok(r.status==='blocked');
await outcome(t.lead_id,{status:'blocked',conflict:null,patched:false});
ok((await c.query('select count(*)::int n from held_research_attempts where lead_id=$1',[ids[0]])).rows[0].n===4);
// A crashed worker is reclaimable only three times, with a fresh token each time.
t=(await claim())[0];let old=t;
for(let i=2;i<=3;i++){await c.query("update held_research_tasks set lease_until=now()-interval '1 second' where lead_id=$1",[t.lead_id]);t=(await claim())[0];ok(t.attempts===i&&t.lease_token!==old.lease_token);}
await c.query("update held_research_tasks set lease_until=now()-interval '1 second' where lead_id=$1",[t.lead_id]);ok(!(await finish(t)).ok);await claim();
ok((await c.query('select status from held_research_tasks where lead_id=$1',[t.lead_id])).rows[0].status==='blocked');
// Concurrent claim skips a row locked by another transaction.
await c.query("update held_research_tasks set status='queued',attempts=0,lease_token=null,lease_until=null,next_attempt_at=now(),priority=0 where lead_id=$1",[ids[3]]);
await c.query("update held_research_tasks set status='queued',attempts=0,lease_token=null,lease_until=null,next_attempt_at=now(),priority=1 where lead_id=$1",[ids[4]]);
await d.query('begin');await d.query('select * from held_research_tasks where lead_id=$1 for update',[ids[3]]);
await c.query("set statement_timeout='2s'");t=(await claim())[0];ok(t.lead_id===ids[4]);await d.query('rollback');
// Rejected staging blocks all patches and persists evidence.
await c.query("update homeowner_requests_staging set staging_status='rejected' where id=$1",[ids[4]]);
gen=(await c.query('select pretrace_generation from homeowner_requests_staging where id=$1',[ids[4]])).rows[0].pretrace_generation;
ok((await finish(t,{cre_review:{}},gen)).reason==='staging_rejected');
await outcome(t.lead_id,{status:'retry',conflict:'staging_rejected',patched:false});
// Final-attempt conflicts record blocked, not the worker's requested done status.
await c.query("update held_research_tasks set attempts=2,next_attempt_at=now(),priority=-1 where lead_id=$1",[ids[4]]);
t=(await claim())[0];ok((await finish(t,{cre_review:{}},gen)).status==='blocked');
await outcome(t.lead_id,{status:'blocked',conflict:'staging_rejected',patched:false});
// Non-object results must fail before changing the task or appending evidence.
t=(await claim())[0];
for(const result of [null,[],['raw evidence'],'text',42,true]) {
  let rejected=false;
  try{await finish(t,{},0,'human_required',t.lease_token,result)}catch(e){rejected=e.code==='22023'}
  ok(rejected);
}
ok((await c.query('select status from held_research_tasks where lead_id=$1',[t.lead_id])).rows[0].status==='running');
ok((await c.query('select count(*)::int n from held_research_attempts where lead_id=$1',[t.lead_id])).rows[0].n===0);
ok((await finish(t,{},0,'human_required')).ok);
await outcome(t.lead_id,{status:'human_required',conflict:null,patched:false});
for (const sql of ['update held_research_attempts set result=\'{}\'','delete from held_research_attempts','truncate held_research_attempts']) {let denied=false;try{await c.query(sql)}catch(e){denied=e.code==='42501'}ok(denied);}
let invalid=false;try{await finish(t,{phone:'no'})}catch(e){invalid=e.code==='22023'}ok(invalid);
await c.query('reset role');for(const role of ['anon','authenticated']){await c.query('set role '+role);for(const sql of ['select * from held_research_tasks','select * from held_research_attempts','select claim_held_research()']){let denied=false;try{await c.query(sql)}catch(e){denied=e.code==='42501'}ok(denied);}await c.query('reset role');}
// Staging cleanup cascades only to tasks; complete immutable evidence survives.
const beforeEvidence=(await c.query('select * from held_research_attempts where lead_id=$1 order by id',[ids[0]])).rows;
ok(beforeEvidence.length===4);
await c.query('delete from homeowner_requests_staging where id=$1',[ids[0]]);
ok((await c.query('select count(*)::int n from homeowner_requests_staging where id=$1',[ids[0]])).rows[0].n===0);
ok((await c.query('select count(*)::int n from held_research_tasks where lead_id=$1',[ids[0]])).rows[0].n===0);
assert.deepEqual((await c.query('select * from held_research_attempts where lead_id=$1 order by id',[ids[0]])).rows,beforeEvidence);checks++;
await c.query('set role service_role');
for (const sql of ['update held_research_attempts set result=\'{}\' where lead_id=$1','delete from held_research_attempts where lead_id=$1']) {
  let denied=false;try{await c.query(sql,[ids[0]])}catch(e){denied=e.code==='42501'}ok(denied);
}
await c.query('reset role');
// Even a no-patch completion must observe the current staging generation.
// It must not mark a changed/rejected lead done or human-required.
const emptyId=(await c.query("insert into homeowner_requests_staging(raw_payload) values ('{\"keep\":1}') returning id")).rows[0].id;
await c.query('set role service_role');
await enqueue([task(emptyId,'empty-patch',-100)]);
t=(await claim())[0];ok(t.lead_id===emptyId);
await c.query("update homeowner_requests_staging set raw_payload=raw_payload||'{\"county_value\":123456}' where id=$1",[emptyId]);
const changed=(await c.query('select raw_payload,pretrace_generation from homeowner_requests_staging where id=$1',[emptyId])).rows[0];
r=await finish(t,{},0,'human_required');
ok(!r.ok && r.status==='retry' && r.reason==='generation_conflict' && !r.patched);
await outcome(emptyId,{status:'retry',conflict:'generation_conflict',patched:false});
assert.deepEqual((await c.query('select raw_payload,pretrace_generation from homeowner_requests_staging where id=$1',[emptyId])).rows[0],changed);checks++;
await c.query("update held_research_tasks set next_attempt_at=now() where lead_id=$1",[emptyId]);
t=(await claim())[0];r=await finish(t,{},changed.pretrace_generation,'done');
ok(r.ok && r.status==='done' && !r.patched);
assert.deepEqual((await c.query('select raw_payload,pretrace_generation from homeowner_requests_staging where id=$1',[emptyId])).rows[0],changed);checks++;
await enqueue([task(emptyId,'rejected-empty',-100)]);
t=(await claim())[0];
await c.query("update homeowner_requests_staging set staging_status='rejected' where id=$1",[emptyId]);
gen=(await c.query('select pretrace_generation from homeowner_requests_staging where id=$1',[emptyId])).rows[0].pretrace_generation;
r=await finish(t,{},gen,'done');ok(!r.ok && r.reason==='staging_rejected');
await outcome(emptyId,{status:'retry',conflict:'staging_rejected',patched:false});
await c.query('reset role');
// Scoped release claims cannot consume unrelated queued work.
const scopedIds=(await c.query("insert into homeowner_requests_staging(raw_payload) select '{}'::jsonb from generate_series(1,2) returning id")).rows.map(x=>x.id);
await c.query('set role service_role');
await enqueue(scopedIds.map(id=>task(id,'scoped',-1000)));
t=(await c.query('select * from claim_held_research_scoped(1,$1)',[[scopedIds[1]]])).rows[0];
ok(t.lead_id===scopedIds[1]);
ok((await c.query('select status from held_research_tasks where lead_id=$1',[scopedIds[0]])).rows[0].status==='queued');
r=await finish(t,{free_research:{court:{source_url:'https://example.org',checked_on:'2026-12-07'}},signer_lookup:{},comptroller_parcel:{parcelid:'exact'},shelby_chain:{},lien_check:{}},0);
ok(r.ok && r.patched);
ok((await c.query('select raw_payload from homeowner_requests_staging where id=$1',[scopedIds[1]])).rows[0].raw_payload.free_research.court.checked_on==='2026-12-07');
ok((await c.query('select * from claim_held_research_scoped(1,$1)',[[scopedIds[1]]])).rows.length===0);
await c.query('reset role');
ok(!(await c.query("select has_function_privilege('anon','claim_held_research_scoped(integer,uuid[])','execute') allowed")).rows[0].allowed);
console.log('PASS '+checks+' assertions: PostgreSQL 17 migration, invoker ACL/RLS, priorities, fingerprint resets/defer, lease tokens, evidence, generation/manual/rejected guards, retries/crashes, SKIP LOCKED.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await d.end();await c.end()});
