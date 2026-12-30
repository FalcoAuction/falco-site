const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),ts=require('typescript');
const {NextRequest,NextResponse}=require('next/server');
function load(file,stubs={},env={}){
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
 const mod={exports:{}};vm.runInNewContext(code,{module:mod,exports:mod.exports,process:{env},URL,URLSearchParams,console,
  require:id=>{if(id in stubs)return stubs[id];if(id==='next/server')return{NextRequest,NextResponse};if(id==='node:crypto')return crypto;throw Error('Unexpected dependency '+id)}}, {filename:file});return mod.exports;
}
const req=(origin='https://falco.llc')=>new NextRequest('https://falco.llc/api/crm/login',{method:'POST',headers:{origin,'x-forwarded-for':'192.0.2.10'},body:JSON.stringify({password:'synthetic'})});
const env={FALCO_SESSION_SECRET:'synthetic-key-not-production',NODE_ENV:'production'};
test('paid providers need both deployment and database permission and fail closed on outages',async()=>{
 for(const flag of [undefined,'0','true','1'])for(const result of [{data:{enabled:true},error:null},{data:{enabled:false},error:null},{data:null,error:{}},null]){
  let reads=0;const db={from(){reads++;return{select(){return this},eq(){return this},async maybeSingle(){if(!result)throw Error('down');return result}}}};
  const guard=load('src/lib/paid-data.ts',{'server-only':{},'@/lib/supabase-admin':{supabaseAdmin:db}},{FALCO_PAID_DATA_ENABLED:flag});
  assert.equal(await guard.paidDataEnabled(),flag==='1' && result?.data?.enabled===true && !result?.error);
  assert.equal(reads,flag==='1'?1:0);
 }
});
test('valid voice callbacks cannot forward or process recordings while calls are off',async()=>{
 const route=load('src/app/api/voice/[step]/route.ts',{
  '@/lib/message-guards':{outreachEnabled:()=>false,callsEnabled:()=>false},
  '@/lib/crm-calls':{HANGUP_TWIML:'<Response><Hangup/></Response>'},
  '@/lib/crm-calls-server':new Proxy({verifyTwilio:()=>true},{get:(o,k)=>k in o?o[k]:()=>{throw Error('No call processing while off')}}),
 });
 for(const step of ['bridge','inbound','recording','dial-done']){
  const res=await route.POST(new NextRequest('https://falco.llc/api/voice/'+step,{method:'POST',body:'CallSid=synthetic'}),{params:Promise.resolve({step})});
  assert.equal(res.status,200);assert.match(await res.text(),/Hangup/);
 }
});
test('rate limit is shared across new application instances and stores only a keyed hash',async()=>{
 let count=0;const keys=[];const db={rpc:async(name,args)=>{assert.equal(name,'consume_request_limit');keys.push(args.p_key);return{data:{allowed:++count<=1,retry_after:600},error:null}}};
 const one=load('src/lib/public-form-guard.ts',{'@/lib/supabase-admin':{supabaseAdmin:db}},env);
 const two=load('src/lib/public-form-guard.ts',{'@/lib/supabase-admin':{supabaseAdmin:db}},env);
 assert.equal(await one.guardPublicForm(req(),'test'),null);
 const refused=await two.guardPublicForm(req(),'test');assert.equal(refused.status,429);assert.equal(refused.headers.get('retry-after'),'600');
 assert.equal(keys[0],keys[1]);assert.match(keys[0],/^[a-f0-9]{64}$/);assert(!keys[0].includes('192.0.2.10'));
});
test('missing configuration, unavailable DB and malformed rate responses fail closed',async()=>{
 for(const result of [{error:{message:'down'},data:null},{error:null,data:null},{error:null,data:{allowed:true,retry_after:0}},{error:null,data:{allowed:'yes',retry_after:600}}]){
  const guard=load('src/lib/public-form-guard.ts',{'@/lib/supabase-admin':{supabaseAdmin:{rpc:async()=>result}}},env);
  assert.equal((await guard.guardPublicForm(req(),'test')).status,503);
 }
 for(const [db,e] of [[null,env],[{rpc:()=>{throw Error('must not read')}},{}],[{rpc:async()=>{throw Error('unavailable')}},env]]){
  const guard=load('src/lib/public-form-guard.ts',{'@/lib/supabase-admin':{supabaseAdmin:db}},e);
  assert.equal((await guard.guardPublicForm(req(),'test')).status,503);
 }
});
test('unrelated Vercel origins cannot bypass public form origin checks',async()=>{
 const guard=load('src/lib/public-form-guard.ts',{'@/lib/supabase-admin':{supabaseAdmin:{rpc:()=>{throw Error('must not read')}}}},env);
 assert.equal((await guard.guardPublicForm(req('https://evil.vercel.app'),'test')).status,403);
});
test('every public caller awaits asynchronous refusal before running its handler',async()=>{
 const files=['agents/signup','buyers/register','chat','crm/login','homeowners/request','inquiry','partners/inquiry','professionals/file','sms/consent','access/check','access/request'];
 for(const file of files){
  const source=fs.readFileSync(`src/app/api/${file}/route.ts`,'utf8');const imports=[...source.matchAll(/from\s+["']([^"']+)["']/g)].map(m=>m[1]);
  const stubs=Object.fromEntries(imports.filter(x=>x!=='next/server').map(x=>[x,new Proxy({}, {get:()=>()=>{throw Error('Handler ran before rate refusal')}})]));
  stubs['@/lib/public-form-guard']={isSameOriginRequest:()=>true,guardPublicForm:async()=>{await Promise.resolve();return NextResponse.json({blocked:true},{status:429})}};
  if(file==='chat')stubs['@/app/v2/situations']={HUB_FAQ:[]};
  const route=load(`src/app/api/${file}/route.ts`,stubs,env);
  assert.equal((await route.POST(req())).status,429,file);
 }
});
test('failed partner login email never creates an authenticated session',async()=>{
 let sessions=0;
 const route=load('src/app/api/access/check/route.ts',{
  '@/lib/public-form-guard':{guardPublicForm:async()=>null},
  '@/lib/access-workflow':{findApprovalByEmail:async()=>({email:'approved@example.test',approvalToken:'synthetic'})},
  '@/lib/partner-login-link':{sendVaultLoginLinkEmail:async()=>{throw Error('provider down')}},
  '@/lib/vault-access-session':{clearVaultApprovalSession:()=>{},setVaultApprovalSession:()=>{sessions++}},
 },env);
 const response=await route.POST(new NextRequest('https://falco.llc/api/access/check',{method:'POST',body:JSON.stringify({email:'approved@example.test'})}));
 assert.equal(response.status,503);assert.equal(sessions,0);assert.equal(response.headers.get('set-cookie'),null);
});
