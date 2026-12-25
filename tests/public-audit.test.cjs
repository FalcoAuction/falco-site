const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { NextRequest, NextResponse } = require('next/server');

function load(file, stubs = {}, env = {}, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, process: { env }, console,
    URL, AbortSignal, ...globals,
    require(id) {
      if (id in stubs) return stubs[id];
      if (id === 'next/server') return { NextRequest, NextResponse };
      if (id === 'node:crypto') return require('node:crypto');
      throw Error('Unexpected dependency: ' + id);
    },
  }, { filename: file });
  return module.exports;
}
const input = load('src/lib/public-input.ts');
const request = body => new NextRequest('https://falco.llc/api/test', {
  method: 'POST', headers: { origin: 'https://falco.llc' }, body: JSON.stringify(body),
});
const guard = { guardPublicForm: async () => null, getClientIp: () => '192.0.2.1' };

test('amounts preserve shorthand and formatted values without truncation', () => {
  for (const [raw, expected] of [['220k',220000],['1.5m',1500000],['$220,000',220000],['1,234.00',1234],['  ',null],[null,null],[0,0],['0',0]]) {
    assert.equal(input.parseAmount(raw), expected, String(raw));
  }
  for (const raw of ['220junk','1,23', '-1','12.50','1e6','Infinity',Infinity,NaN,{},[],2147483648]) {
    assert.throws(() => input.parseAmount(raw), undefined, String(raw));
  }
});
test('dates reject rollover, incomplete dates and impossible leap days', () => {
  for (const date of ['2027-02-31','2027-02-29','2026-13-01','02/31/2027','2026-1-1','']) assert.equal(input.validDate(date), false, date);
  for (const date of ['2028-02-29','2027-02-28','2026-12-31']) assert.equal(input.validDate(date), true, date);
  for (const days of ['14x',-1,0,'1.5',3651]) assert.throws(() => input.parseDays(days));
  assert.equal(input.parseDays('14'),14);
  for (const count of ['12years','1.5',-1,Infinity,{},2147483648]) assert.throws(() => input.parseCount(count));
  assert.equal(input.parseCount('1,200'),1200);assert.equal(input.parseCount('0'),0);
});
test('seller endpoint rejects bad amounts and dates before persistence', async () => {
  let writes = 0; let stored;
  const route = load('src/app/api/homeowners/request/route.ts', {
    '@/lib/public-input': input, '@/lib/public-form-guard': guard,
    '@/lib/inbound-forms': { submitHomeownerRequest: async value => { writes++; stored=value; return {ok:true}; } },
  });
  for (const body of [null,[],{mortgageBalance:'220x'},{trusteeSaleDate:'2027-02-31'}]) assert.equal((await route.POST(request(body))).status,400);
  assert.equal(writes,0);
  assert.equal((await route.POST(request({mortgageBalance:'220k',trusteeSaleDate:'2028-02-29'}))).status,200);
  assert.equal(stored.mortgageBalance,220000);
});
test('buyer endpoint rejects reversed ranges and preserves unknown funding', async () => {
  let writes=0;let stored;
  const route=load('src/app/api/buyers/register/route.ts', {
    '@/lib/public-input': input,'@/lib/public-form-guard':guard,
    '@/lib/buyer-registrations':{registerBuyer:async value=>{writes++;stored=value;return{ok:true,alreadyExisted:false};}},
  });
  for(const body of [{priceMin:'500k',priceMax:'200k'},{priceMin:'oops'},{closeSpeedDays:'14days'},null]) assert.equal((await route.POST(request(body))).status,400);
  assert.equal(writes,0);
  assert.equal((await route.POST(request({priceMin:'200k',priceMax:'1.5m'}))).status,200);
  assert.equal(stored.priceMax,1500000);assert.equal(stored.cashReady,null);
});

function dbFor(result) {
  const writes=[];
  return {writes,from(table){return{insert(row){writes.push({table,row});return this;},select(){return this;},async single(){return result;}};}};
}
test('duplicate buyer insert cannot modify stored profile or trigger notifications', async () => {
  const db=dbFor({error:{code:'23505'},data:null});
  const buyer=load('src/lib/buyer-registrations.ts', {
    resend:{Resend:class{constructor(){throw Error('No email expected');}}},
    '@/lib/supabase-admin':{supabaseAdmin:db}, '@/lib/inbound-forms':{confirmationTemplate(){throw Error('No notification expected');}},
  });
  const result=await buyer.registerBuyer({email:'Buyer@example.test',fullName:'Synthetic',cashReady:null});
  assert.equal(result.ok,true);assert.equal(result.alreadyExisted,true);
  assert.equal(db.writes.length,1);assert.equal(db.writes[0].row.cash_ready,null);
  assert.equal(result.registration.id,'');
});
test('phone-only seller stores a null email and does not send confirmation',async()=>{
  const db=dbFor({data:{id:'synthetic'},error:null});
  const inbound=load('src/lib/inbound-forms.ts',{
    resend:{Resend:class{constructor(){throw Error('No provider configured');}}},
    '@/lib/supabase-admin':{supabaseAdmin:db},
    '@/lib/video-leads-server':{postForVideoCode:async()=>null},
  });
  const result=await inbound.submitHomeownerRequest({email:'',fullName:'Synthetic',phone:'(615) 555-0100',propertyAddress:'Example only'});
  assert.equal(result.ok,true);assert.equal(db.writes[0].row.email,null);
  const refused=await inbound.submitHomeownerRequest({email:'',fullName:'Synthetic',phone:'123'});
  assert.equal(refused.ok,false);assert.equal(db.writes.length,1);
});
test('seller and partner duplicates preserve the original and capture a separate follow-up',async()=>{
  for(const kind of ['seller','partner']){
    const writes=[];
    const db={from(table){return{insert(row){writes.push({table,row});return this;},select(){return this;},async single(){return table==='general_inquiries'?{data:{id:'followup'},error:null}:{data:null,error:{code:'23505'}};}};}};
    const inbound=load('src/lib/inbound-forms.ts',{
      resend:{Resend:class{constructor(){throw Error('No real email');}}},'@/lib/supabase-admin':{supabaseAdmin:db},
      '@/lib/video-leads-server':{postForVideoCode:async()=>null},
    });
    const method=kind==='seller'?'submitHomeownerRequest':'submitPartnerInquiry';
    const result=await inbound[method]({email:'synthetic@example.test',fullName:'Synthetic',propertyAddress:'Example',company:'Example Firm'});
    assert.equal(result.ok,true);assert.equal(result.id,'followup');assert.equal(writes.length,2);assert.equal(writes[1].table,'general_inquiries');
  }
});
test('partner counts reject malformed values before persistence',async()=>{
  let writes=0;let stored;
  const route=load('src/app/api/partners/inquiry/route.ts',{
    '@/lib/public-input':input,'@/lib/public-form-guard':guard,
    '@/lib/inbound-forms':{submitPartnerInquiry:async value=>{writes++;stored=value;return{ok:true};}},
  });
  assert.equal((await route.POST(request({yearsInBusiness:'12years'}))).status,400);assert.equal(writes,0);
  assert.equal((await route.POST(request({yearsInBusiness:'12',dealsPerYear:'1,200'}))).status,200);
  assert.equal(stored.yearsInBusiness,12);assert.equal(stored.dealsPerYear,1200);
});
test('chat works while enrichment is off, with shared cap and bounded completion',async()=>{
  let requests=0;let budget;
  const route=load('src/app/api/chat/route.ts',{
    '@/lib/public-form-guard':guard,'@/app/v2/situations':{HUB_FAQ:[]},
    '@/lib/inbound-forms':{submitGeneralInquiry(){throw Error('No lead in this reply');}},
    '@/lib/supabase-admin':{supabaseAdmin:{rpc:async(name,args)=>{budget=args;return{data:{allowed:true},error:null};}}},
  },{OPENAI_API_KEY:'synthetic',FALCO_PAID_DATA_ENABLED:'0'}, {fetch:async(url,options)=>{
    requests++;const body=JSON.parse(options.body);assert.equal(body.max_completion_tokens,2048);
    return{ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({reply:'How can we help?',lead:null})}}]})};
  }});
  const result=await route.POST(request({messages:[{role:'user',content:'How does it work?'}]}));
  assert.equal(result.status,200);assert.equal(requests,1);assert.equal(budget.p_limit,100);assert.equal(budget.p_window_seconds,3600);
  assert.match(budget.p_key,/^[a-f0-9]{64}$/); // consume_request_limit SQL contract
});
test('chat kill switch, exhausted cap and reservation outage prevent paid requests',async()=>{
  for(const mode of ['off','exhausted','outage']){
    const route=load('src/app/api/chat/route.ts',{
      '@/lib/public-form-guard':guard,'@/app/v2/situations':{HUB_FAQ:[]},'@/lib/inbound-forms':{},
      '@/lib/supabase-admin':{supabaseAdmin:{rpc:async()=>{if(mode==='outage')throw Error('down');return{data:{allowed:false}};}}},
    },{OPENAI_API_KEY:'synthetic',FALCO_CHAT_ENABLED:mode==='off'?'0':'1'},{fetch(){throw Error('Paid provider must not run');}});
    assert.equal((await route.POST(request({messages:[{role:'user',content:'Hello'}]}))).status,503);
  }
});
test('county records deduplicate staging/live identities and exclude missing addresses',async()=>{
  const rows=[{property_address:'123 Main St.',trustee_sale_date:'2026-12-15',raw_payload:null},
    {property_address:'123 MAIN ST',trustee_sale_date:'2026-12-15',raw_payload:null},
    {property_address:null,trustee_sale_date:'2026-12-15',raw_payload:null}];
  const db={from(){return{select(){return this},ilike(){return this},eq(){return this},in(){return this},not(){return this},order(){return this},async range(){return{data:rows,error:null}}}}};
  const stats=load('src/lib/county-stats.ts',{'server-only':{},'./supabase-admin':{supabaseAdmin:db}});
  assert.equal((await stats.getCountyStats('Davidson')).tracked,1);
});
test('analytics failure cannot turn a saved request into an error; failed saves emit no success event',async()=>{
  let ok=true,events=0;
  const form=load('src/app/v2/step-form.tsx',{
    'react/jsx-runtime':{},react:{},'next/link':{},'@/lib/public-input':input,'@/lib/sms-consent':{},
    '@/lib/video-leads':load('src/lib/video-leads.ts'),
  },{}, {window:{gtag(){events++;throw Error('analytics blocked');}},fetch:async()=>({ok,json:async()=>({ok,error:ok?undefined:'Save failed'})})});
  assert.equal(await form.postJson('/api/homeowners/request',{},'Fallback'),null);assert.equal(events,1);
  ok=false;assert.equal(await form.postJson('/api/homeowners/request',{},'Fallback'),'Save failed');assert.equal(events,1);
});
