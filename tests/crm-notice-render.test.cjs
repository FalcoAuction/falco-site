const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(path, imports) {
  const exports = {}
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText
  vm.runInNewContext(output, { exports, require: key => imports[key] ?? require(key), URL, URLSearchParams, console })
  return exports
}

test('Today, ranked list and lead detail render both current notice decisions', async () => {
  const today = new Date().toISOString().slice(0, 10)
  const staged = ['mackie_wolf_trustee','nashville_codes','mackie_wolf_trustee','nashville_codes'].map((bot_source,i) => ({
    id: '00000000-0000-4000-8000-00000000000'+i, bot_source, county:'Davidson',
    pipeline_lead_key:'file'+i, property_address:['Removed Address','Closed Address','Listed Address','Cited Address'][i],
    phone:'6155550100', trustee_sale_date:today, mackie_notice_hold:i===0?'stale_notice':null,
    nashville_code_disposition: i===1?'done':i===3?'open':null,
    raw_payload: bot_source==='nashville_codes'?{nashville_codes:{Request_Nbr:'26-123', Status:i===1?'DONE':'OPEN'}}:{},
  }))
  staged.push({ ...staged[3], bot_source:"warn_notices", id:"00000000-0000-4000-8000-000000000005",
    full_name:"Akzo Nobel", property_address:"20 Culvert Street", nashville_code_disposition:null,
    raw_payload:{warn:{company:"Akzo Nobel",effective:"2099-01-01",worksite_parcel_status:"previous_observation",worksite_parcel:{checked_on:"2026-11-01",
      county:"davidson",match_basis:"exact_worksite_address",parcel_id:"10508026600",property_address:"20 CULVERT ST",
      recorded_owner:"AKZO NOBEL COATINGS INC",county_appraisal:9648500,land_use:"HEAVY MANUFACTURING",
      source_url:"https://maps.nashville.gov/arcgis/rest/services/Cadastral/Parcels/MapServer/0/query"}}}})
  const opportunity = s => ({...s, staging_id:s.id, captured_on:today, sale_date:today, fit_label:'Foreclosure', rank:1})
  const tables = {
    homeowner_requests_staging: staged, lead_opportunities:staged.map(opportunity),
    crm_visible_opportunities:staged.slice(2).map(opportunity),
    dialer_lead_workflow:staged.map(s=>({listing_slug:s.pipeline_lead_key,status:'working', next_action_at:today})),
  }
  const db = {from(name) {
    let rows = tables[name] ?? []
    // This fixture contains only historical/unverified city cases. The current-evidence SQL view excludes them.
    if (name === "crm_visible_opportunities") rows = rows.filter(r => !["memphis_codes","knoxville_poh","johnson_city_bdsr","mtn_cities_codes"].includes(r.bot_source))
    const query = {select(cols) {
      if(name==='lead_opportunities') assert.equal(cols,'captured_on','raw ranking used outside snapshot-day lookup')
      return this
    }, eq(k,v){rows=rows.filter(r=>r[k]===v);return this}, in(k,v){rows=rows.filter(r=>v.includes(r[k]));return this},
    neq(k,v){rows=rows.filter(r=>r[k]!==v);return this},not(k,op,v){if(k==='bot_source' && op==='in') rows=rows.filter(r=>!v.slice(1,-1).split(',').includes(r[k]));return this}, or(){return this},order(){return this}, limit(n){rows=rows.slice(0,n);return this},range(lo,hi){rows=rows.slice(lo,hi+1);return this},
    gte(){return this},lte(){return this},maybeSingle(){return {data:rows[0]??null}},then(done){return Promise.resolve({data:rows,count:rows.length}).then(done)}}
    return query
  }}
  const imports = { '@/lib/pretrace-state': { pretraceGeneration: async () => 7 },'server-only':{},react:{...React,cache:f=>f},'@/lib/supabase-admin':{supabaseAdmin:db},
    '@/app/crm/sale-results': { SaleHistory: () => null, SaleChanges: () => null }, './missing-outcomes': { MissingOutcomes: () => null }, '@/lib/pipeline-watch': { readPipelineProblems: async () => [] }, '@/lib/crm-brain-server': { getBrain: async () => ({ ranking: null, notes: [], notesDay: null }) }, '@/lib/crm-brain': { brainForLead: () => ({ ranked: null, of: 0, note: null }), brainAgeDays: () => 0 },
    '@/lib/partner-routing-server': { routedTags: async () => new Map(), routedLeadIds: async () => [], listRoutings: async () => ({ ready: true, rows: [] }) }, '@/lib/auction-firms': { AUCTION_FIRMS: [] }, './routing-card': { RoutingCard: () => null }, './outcome-log': { OutcomeLog: () => null }, './proof-heirs': { ProofAndHeirs: () => null }, './value-range-line': { ValueRangeLine: () => null }, './net-simulator': { NetSimulator: () => null }, '@/lib/value-range-server': { valueChecks: async () => new Map() }, './street-view': { StreetView: () => null }, '@/lib/crm-land':{},'@/lib/land-evidence':{ landEvidence:()=>null },'@/lib/dialer-data':{getWorkflow:()=>null,listActivities:()=>[]}}
  for (const name of ['same-property','partner-routing','pilot-review','dialer-types','trustee-notice','chattanooga-research','memphis-research','knoxville-research','mt-juliet-research','nashville-codes','warn-evidence','aircraft-evidence','memphis-valuation','estate-trustee-notices','crm-data']) {
    imports['@/lib/'+name]=load('src/lib/'+name+'.ts',imports)
  }
  imports['@/lib/crm-data']={...imports['@/lib/crm-data'],bucketCounts:()=>({assets:0,commercial:0}),mathSheetIdFor:()=>null}
  imports['@/lib/crm-session']={requireCrmSession:async()=>{}}
  imports['@/app/crm/ui']=load('src/app/crm/ui.tsx',imports)
  Object.assign(imports,{'next/link':{default:({href,children})=>React.createElement('a',{href},children)},
    'next/navigation':{notFound:()=>assert.fail('Missing lead')},'@/app/crm/icons':{Icon:()=>null},
    '@/app/crm/row-link':{RowLink:({children})=>React.createElement('tr',null,children)},
    './contents-form':{ContentsForm:()=>null},'./log-form':{},'./sheet-thumb':{},'@/app/crm/math-sheet/[id]/math-sheet-content':{},
    '@/app/crm/math-sheet/[id]/load-snapshot':{}})
  imports['@/app/crm/pilot-review-card']=load('src/app/crm/pilot-review-card.tsx',imports)
  imports['@/app/crm/hearing-record']=load('src/app/crm/hearing-record.tsx',imports)
  imports['@/app/crm/johnson-hearing-record']=load('src/app/crm/johnson-hearing-record.tsx',imports)
  imports['@/app/crm/closure-receiver-record']=load('src/app/crm/closure-receiver-record.tsx',imports)
  Object.assign(imports,{'./call-actions':{CallButton:({label})=>React.createElement('button',null,label??'Call')},'./calls':{CallLog:()=>null},
    '@/lib/crm-calls-server':{listCalls:async()=>[]},'@/lib/sms-draft-approval-server':{draftsByIds:async()=>new Map()}})
  imports['@/lib/lead-contact']=load('src/lib/lead-contact.ts',imports)
  // The lead page asks the contact gate: the real gate and call target, over reads that find no do-not-contact request
  // (none of these leads has one; those are covered in crm-smoke.test.cjs and contact-gate.test.cjs).
  imports['@/lib/house-opt-outs'] = { houseOptOuts: async () => new Map(), houseRefusal: async () => null }
  Object.assign(imports['@/lib/crm-calls-server'], { dncInputs: async () => ({ metadata: [], doNotCallLogged: false }), textedStop: async () => false, ownerLabel: () => 'the owner' })
  for (const name of ['crm-calls', 'crm-call-target', 'contact-gate']) imports['@/lib/' + name] = load('src/lib/' + name + '.ts', imports)
  const render = async (path,props) => renderToStaticMarkup(await load('src/app/crm/(app)/'+path+'page.tsx',imports).default(props))
  for (const html of [await render('',{}),await render('leads/',{searchParams:Promise.resolve({})})]) {
    assert.doesNotMatch(html,/Removed Address|Closed Address/)
    assert.match(html,/Listed Address/)
    assert.match(html,/Cited Address/)
  }
  for (const [i,s] of staged.entries()) {
    const html = await render('leads/[id]/',{params:Promise.resolve({id:s.id})})
    assert.match(html,new RegExp(s.property_address))
    if(i<2) {
      assert.doesNotMatch(html,/href="(?:tel|sms):/)
      assert.match(html,i===0?/Stale trustee notice/:/Metro case marked DONE/)
    } else if (s.bot_source === "warn_notices") {
      assert.match(html,/Employment notice date\(s\).*2099-01-01/)
      assert.match(html,/County appraisal.*9,648,500/)
      assert.match(html,/Recorded property owner.*AKZO NOBEL COATINGS INC/)
      assert.match(html,/10508026600/)
      assert.match(html,/Previous parcel observation.*2026-11-01/)
      assert.doesNotMatch(html,/href="(?:tel|sms):|Routes to /)
    } else assert.match(html,/<button>Call<\/button>[^]*<button>\(\d{3}\) \d{3}-\d{4}<\/button>/)
  }
  const parcel = '089038 B00021', key = 'notice-key'
  const valued = {...staged[2], id:'00000000-0000-4001-8000-000000001110', county:'shelby', bot_source:'memphis_daily_news',
    property_address:'123 Example St', pipeline_lead_key:key, property_value:41500, property_value_source:'shelby_trustee_assessment_estimate',
    owner_name_records:'Legacy owner field',raw_payload:{structured:{borrower:'Notice Borrower'},extracted:{parcel},shelby_arcgis:{parid:parcel,owner:'Assessor Name'}},
    shelby_value_review:{status:'verified_assessment',valuation_method:'county_tax_assessment_divided_by_class_ratio',county:'shelby',
      notice_key:key,notice_address:'123 Example St',parcel_id:parcel,source_url:'https://apps2.shelbycountytrustee.com/Parcel?parcel=089038+B00021',
      tax_class:'R',assessment_ratio:0.25,assessed_value:10375,estimated_appraisal:41500,tax_year:2026,bill_number:1,owner:'Tax Bill Name'}}
  staged.push(valued)
  const valuedPage=()=>render('leads/[id]/',{params:Promise.resolve({id:valued.id})})
  const assessment=await valuedPage()
  assert.match(assessment,/<dt>Assessment-derived estimate<\/dt><dd>\$41,500/)
  assert.match(assessment,/County tax assessment \(2026\).*?\$10,375 \/ 25% class ratio/)
  assert.match(assessment,/<dt>Notice borrower<\/dt><dd>Notice Borrower/)
  assert.match(assessment,/<dt>Owner on county tax bill<\/dt><dd>Tax Bill Name/)
  assert.match(assessment,/<dt>Owner on assessor parcel record<\/dt><dd>Assessor Name/)
  assert.doesNotMatch(assessment,/Legacy owner field|verified appraisal/i)
  valued.shelby_value_review.notice_key='other'
  valued.raw_payload.shelby_arcgis.parid='wrong'
  assert.doesNotMatch(await valuedPage(),/Tax Bill Name|Assessor Name|County tax assessment/)
  valued.raw_payload.extracted.parcel='074075 00026C'
  valued.raw_payload.shelby_arcgis.parid='074075  00026C'
  assert.match(await valuedPage(),/<dt>Owner on assessor parcel record<\/dt><dd>Assessor Name/)
  staged.pop()
  const postponement = {...valued,id:'00000000-0000-4001-8000-000000001111',trustee_sale_date:'2027-01-05',
    pipeline_lead_key:require('node:crypto').createHash('sha1').update('memphis_daily_news|FD101').digest('hex'),
    raw_payload:{structured:{tdn_no:'FD101',substitute_trustee:'Foundation Legal Group, LLP'},
      memphis_trustee_calendar:{notice_id:'FD101',status:'postponed',source_url:'https://sales.thefoundationlegalgroup.com/',
        property_address:valued.property_address,checked_on:'2026-11-22',listing:{date:'2027-01-05',prior_date:'2026-12-01',time:'12:00 PM'}}}}
  staged.push(postponement)
  const screen = row => render('leads/[id]/',{params:Promise.resolve({id:row.id})})
  assert.match(await screen(postponement),/Previous sale date.*2026-12-01.*Rescheduled trustee sale.*2027-01-05 12:00 PM/)
  postponement.trustee_sale_date='2026-12-01'
  assert.doesNotMatch(await screen(postponement),/Trustee sale postponed/)
  staged.pop()
  const estate={...staged[2],id:'00000000-0000-4001-8000-000000001112',bot_source:'court_notices',distress_type:'PROBATE',
    county:'shelby',admin_notes:'Probate P1. Representatives: Unsupported. Attorney: Unsupported.', raw_payload:{
      kind:'probate_notice_to_creditors',court_notice:{county:'shelby',docket:'P1',decedent:'Kim',attorney:{names:['Estate Counsel']},
        representatives:[{name:'Jane',role:'administrator'}]}, probate_review:{estate_key:'shelby|P1',contact_hold:true,
          sale_authority_verified:false,decedent_names_printed:['Kim','Kimm'],attorney_draft_status:'hold',
          attorney_draft_hold_reasons:['conflicting_decedent_names']}}}
  staged.push(estate)
  const held=await screen(estate)
  assert.match(held,/Conflicting printed decedent names.*Kim \/ Kimm.*Jane \(administrator\).*Estate Counsel.*Estate sale authority.*Unverified/)
  assert.match(held,/On hold pending authority verification.*conflicting decedent names/)
  assert.doesNotMatch(held,/Unsupported|<dt>Owner<|href="(?:tel|mailto|sms):/)
  estate.raw_payload.court_notice.representatives=[]
  assert.match(await screen(estate),/No named representative/)
  estate.raw_payload.probate_review.estate_key='shelby|Other'
  assert.doesNotMatch(await screen(estate),/Estate Counsel/)
  delete estate.raw_payload.probate_review
  estate.pipeline_lead_key=require('node:crypto').createHash('sha1').update('court_notice|probate_notice_to_creditors|shelby|P1').digest('hex')
  assert.match(await screen(estate),/Structured review pending.*Estate Counsel.*On hold pending authority verification/)
  staged.pop()
  const crm = imports['@/lib/crm-data']
  const baseline = await crm.getToday()
  const baselineWorking = (await crm.listLeads('working')).rows.map(r => r.slug).sort().join(',')
  const statuses = ['closed','litigation_review','ambiguous','not_found','identity_mismatch','corrected',null]
  for(let i=0;i<28;i++) {
    const slug='chatt-held-'+i, status=statuses[i%statuses.length]
    const review=status ? {status,official_statuses:['C'],checked_on:today} : null
    const row={...staged[0], id:'00000000-0000-4001-8000-'+String(i).padStart(12,'0'),
      pipeline_lead_key:slug,bot_source:'chattanooga_codes',property_address:'Held Chattanooga '+i,
      mackie_notice_hold:null,review,city_review:review}
    staged.push(row)
    tables.dialer_lead_workflow.unshift({listing_slug:slug,status:'working',next_action_at:today})
  }
  const after=await crm.getToday()
  assert.equal(after.counts.working,baseline.counts.working)
  assert.equal(after.due.length,baseline.due.length,'held callbacks must not consume the first 25 slots')
  assert.ok(after.due.every(row=>!row.slug.startsWith('chatt-held-')))
  assert.equal((await crm.listLeads('working')).rows.map(r=>r.slug).sort().join(','),baselineWorking)
  const detail=await render('leads/[id]/',{params:Promise.resolve({id:'00000000-0000-4001-8000-000000000000'})})
  assert.match(detail,/<dt>City case status<\/dt><dd>Closed<\/dd>/)
  assert.match(detail,/<dt>City status codes<\/dt><dd>C<\/dd>/)

  const memphis={...staged[0],id:'00000000-0000-4001-8000-000000000100',pipeline_lead_key:'memphis-workflow',
    bot_source:'memphis_codes',property_address:'Research-only Memphis address',raw_payload:{memphis_311:{INCIDENT_NUMBER:'123'}}}
  staged.push(memphis)
  tables.dialer_lead_workflow.unshift({listing_slug:memphis.pipeline_lead_key,status:'working',next_action_at:today})
  tables.crm_visible_opportunities.push(opportunity(memphis))
  const readOnly=await render('leads/[id]/',{params:Promise.resolve({id:memphis.id})})
  assert.match(readOnly,/Awaiting a bound city review/)
  assert.doesNotMatch(readOnly,/<button>|href="(?:tel:|sms:|mailto:)|<form|FALCO fee|<dt>Owner<\/dt>/)
  for(const path of ['', 'leads/']) assert.doesNotMatch(await render(path,{searchParams:Promise.resolve({})}),/Research-only Memphis address/)
  assert.equal((await crm.getToday()).counts.working,baseline.counts.working)
  assert.equal((await crm.listLeads('working')).rows.map(r=>r.slug).sort().join(','),baselineWorking)

  const knox = {...memphis, id:'00000000-0000-4001-8000-000000000101',pipeline_lead_key:'historical-knox',
    property_address:'Historical Knoxville address',bot_source:'knoxville_poh',raw_payload:{poh_section:'boarding'}}
  staged.push(knox)
  tables.dialer_lead_workflow.unshift({listing_slug:knox.pipeline_lead_key,status:'working',next_action_at:today})
  tables.crm_visible_opportunities.push(opportunity(knox))
  const legacy = await render('leads/[id]/',{params:Promise.resolve({id:knox.id})})
  assert.match(legacy,/Historical or unverified hearing record/)
  assert.doesNotMatch(legacy,/<button>|href="(?:tel:|sms:|mailto:)|<form|FALCO fee/)
  for (const path of ['', 'leads/']) assert.doesNotMatch(await render(path,{searchParams:Promise.resolve({})}),/Historical Knoxville address/)
  const cityPacket = 'https://johnsoncitytn.civicweb.net/document/1234/agenda.pdf'
  const johnson = {...knox, id:'00000000-0000-4001-8000-000000000102', bot_source:'johnson_city_bdsr',
    pipeline_lead_key:require('node:crypto').createHash('sha1').update('johnson_city_bdsr|CEPM202400123').digest('hex'),
    property_address:'132 Spring St, Johnson City, TN', raw_payload:{johnson_city_bdsr:{address:'132 Spring St',
      case_number:'CEPM202400123',meeting_on:'2026-02-26',stage:'docket_removal_reported',source_url:cityPacket,
      minutes_evidence:{meeting_on:'2026-03-26',source_url:cityPacket}}}}
  staged.push(johnson)
  tables.dialer_lead_workflow.unshift({listing_slug:johnson.pipeline_lead_key,status:'working',next_action_at:today})
  tables.crm_visible_opportunities.push(opportunity(johnson))
  const herald = {...staged[0], id:'00000000-0000-4001-8000-000000000098', bot_source:'hamilton_county_herald',
    pipeline_lead_key:'herald-expired', herald_elapsed_sale_date:'2026-10-01', source_url:'https://www.hamiltoncountyherald.com/ViewNotice.aspx?id=1'}
  staged.push(herald)
  const expired = await render('leads/[id]/',{params:Promise.resolve({id:herald.id})})
  assert.match(expired,/Herald advertised sale date elapsed/)
  assert.match(expired,/2026-10-01/)
  assert.doesNotMatch(expired,/tel:|sms:|<form|hand_to_auction/)
  const removed = await render('leads/[id]/',{params:Promise.resolve({id:johnson.id})})
  assert.match(removed,/Docket removal recorded 2026-03-26/)
  assert.doesNotMatch(removed,/<button>|href="(?:tel:|sms:|mailto:)|<form|FALCO fee/)
  for (const path of ['', 'leads/']) assert.doesNotMatch(await render(path,{searchParams:Promise.resolve({})}),/132 Spring St/)
  assert.equal((await crm.getToday()).counts.working,baseline.counts.working)
  assert.equal((await crm.listLeads('working')).rows.map(r=>r.slug).sort().join(','),baselineWorking)

})

test('Chattanooga research binds the city case and uses only the matching county review', () => {
  const { createHash } = require('node:crypto')
  const { chattanoogaGroups, chattanoogaParcel, assessorSource, cityCsv } = load('src/lib/chattanooga-research.ts', {
    'server-only':{}, '@/lib/supabase-admin':{},
  })
  function example(case_number) {
    const street = '404 TUNNEL BLVD'
    return { id:case_number, bot_source:'chattanooga_codes', property_address:street+', Chattanooga, TN',
      pipeline_lead_key:createHash('sha1').update('chattanooga_codes|'+case_number+'|'+street).digest('hex'),
      county:'Hamilton County', case_number, staging_status:'pending', property_value:9900000,
      parcelReview:{ case_number, property_address:street, county_file_stamp:'roll v1', source_url:assessorSource,
        status:'exact_county_address',parcel:'147I-K-028.01',recorded_owner:'County owner',county_appraisal:6685000 },
      review:{case_number,property_address:street,checked_on:'2026-11-22',source_modified_on:'2026-11-20',
        source_sha256:'a'.repeat(64),source_url:cityCsv,record_ids:['3'],official_statuses:['INPR'],status:'active',
        serious_active_count:1,current_code_signal:true,active_descriptions:['Unsafe roof'],
        serious_active_records:[{record_id:'3',status:'INPR',description:'Unsafe roof',flag_dangerous:'true'}]}}
  }
  const a=example('CE1'), b=example('CE2')
  const [group]=chattanoogaGroups([a,b])
  assert.equal(group.cases.length,2)
  assert.equal(chattanoogaGroups([a,{...a,id:'duplicate'}])[0].cases.length,1)
  const clipped={...a,review:{...a.review,evidence_truncated:true,record_ids:[],active_descriptions:[],serious_active_count:3}}
  assert.equal(chattanoogaGroups([clipped])[0].cases[0].seriousCount,3)
  assert.equal(chattanoogaGroups([{...clipped,review:{...clipped.review,serious_active_records:[]}}]).length,0)
  assert.equal(group.assessor.value,6685000)
  assert.equal(group.cases[0].records[0].dangerous,true)
  for(const status of ['closed','litigation_review','corrected','ambiguous','not_found']) {
    assert.equal(chattanoogaGroups([{...a,review:{...a.review,status}}]).length,0)
  }
  for(const patch of [{pipeline_lead_key:'wrong'},{county:'Other'},{case_number:'CE3'}]) {
    assert.equal(chattanoogaGroups([{...a,...patch}]).length,0)
    assert.equal(chattanoogaParcel({...a,...patch}).assessor,null)
  }
  for(const parcelReview of [null,{...a.parcelReview,status:'ambiguous_address'},
      {...a.parcelReview,status:'no_exact_address'},{...a.parcelReview,case_number:'CE2'}]) {
    assert.equal(chattanoogaGroups([{...a,parcelReview}])[0].assessor,null)
  }
})

test('Memphis requires the bound city incident, a current structural review and the reported address', () => {
  const { memphisEvidence } = load('src/lib/memphis-research.ts',{'server-only':{},'@/lib/supabase-admin':{}})
  const attrs={INCIDENT_NUMBER:'123',Location_Address:'10 Main Street',Unit_Address:'Unit B',CITY:'Memphis',STATE:'TN',ZipCode:'38103',PARCEL_ID:' 045059  00009C ',REPORTED_DATE:123000}
  const review={finding:'structural_request',checked_on:'2026-11-19',incident_number:'123',request_type:'CE-Dilapidated',
    request_status:'Open',department:'Code Enforcement',reported_at_ms:123000,closed_at_ms:null,resolved_at_ms:null,resolution_code:null,parcel_as_reported:' 045059  00009C ',
    source_url:"https://311.memphistn.gov/server/rest/services/311/311_Request_Map_PROD/FeatureServer/0/query?where=INCIDENT_NUMBER%3D%27123%27&f=json"}
  const row={bot_source:'memphis_codes',county:'Shelby County',pipeline_lead_key:require('node:crypto').createHash('sha1').update('memphis_codes|123').digest('hex'),
    property_address:'10 Main Street, Unit B, Memphis, TN 38103',staging_status:'pending'}
  const read=(change={},stage={})=>memphisEvidence({...row,...stage,raw_payload:{memphis_311:attrs,memphis_codes_review:{...review,...change}}},'2026-11-22')
  assert.equal(read().eligible,true)
  assert.equal(read().parcel,'045059  00009C')
  assert.equal(read({parcel_as_reported:'045059 00009C'}).eligible,false)
  const link=new URL(read().url)
  assert.equal(link.searchParams.get('outFields'),'OBJECTID,INCIDENT_NUMBER,INCIDENT_ID,DEPARTMENT,REQUEST_TYPE,REQUEST_STATUS,Request_Sub_Status,Location_Address,Unit_Address,CITY,STATE,ZipCode,PARCEL_ID,REPORTED_DATE,last_edited_date,Closed_Date,RESOLVED_DATE,RESOLUTION_CODE,RESOLUTION_SUMMARY')
  assert.equal(link.searchParams.get('where'),"INCIDENT_NUMBER='123'")
  assert.equal(read({request_status:'Pending Litigation'}).eligible,true)
  for(const change of [{checked_on:'2026-11-18'},{checked_on:'2026-11-23'},{checked_on:'2026-02-31'},{checked_on:''},
    {incident_number:'456'},{source_url:review.source_url.replace('123','456')},{source_url:review.source_url.replace('311.memphistn.gov','example.test')},
    {request_type:'CE-Code Miscellaneous'},{request_status:'Closed'},{resolution_code:'Closed'},{closed_at_ms:125000},
    {reported_at_ms:12},{department:'Solid Waste'},{parcel_as_reported:'1 B'},...['terminal_request','ambiguous','identity_conflict','not_returned','disposition_review'].map(finding=>({finding}))]) assert.equal(read(change).eligible,false)
  for(const stage of [{staging_status:'rejected'},{county:'Other'},{pipeline_lead_key:'bad'},{property_address:'10 Main Street, Unit A, Memphis, TN 38103'}]) assert.equal(read({},stage).eligible,false)
  assert.match(read({finding:'terminal_request',request_status:'Closed'}).disposition,/Closed/)
})

test('Knoxville separates the petition, dated complaint and exact county bill', () => {
  const {knoxvilleEvidence: read} = load('src/lib/knoxville-research.ts',{'server-only':{},'@/lib/supabase-admin':{}})
  const address='2208 Adair Avenue, Knoxville, TN', parcel='070PK007', number='CE-26-006926'
  const city={case_number:number,parcel_id:parcel,source_url:'https://knoxvilleworksearch.knoxvilletn.gov/recorddetails.html?RecordID='+number,
    status:'In Violation',status_date:'2026-10-21',checked_on:'2026-11-22'}
  const review={case_number:number,parcel_id:parcel,property_address:address,violations:'STRUCTURAL',document_kind:'poh_agenda',
    status:'agenda_outcome_unverified',meeting_cancelled:false,hearing_date:'2026-10-30',checked_on:'2026-11-22',source_sha256:'b'.repeat(64),
    source_page_url:'https://www.knoxvilletn.gov/173/Better-Building-Board-Public-Officer-Hea',
    source_url:'https://www.knoxvilletn.gov/DocumentCenter/View/1255', city_record:city}
  const roll={case_number:number,parcel_id:parcel,property_address:address,owner:'COOTS JIMMY L & DONNA A',appraised_value:111000,
    tax_year:2026,checked_on:'2026-11-22',source_url:'https://propertytax.knoxcountytn.gov/property-tax/bill/070PK-007/2026'}
  const raw={poh_section:'case',parcel_id:parcel,case_number:number,knoxville_hearing_review:review,knox_assessor:roll}
  const row={bot_source:'knoxville_poh',county:'Knox County',pipeline_lead_key:'a70580656630c313a8eafa56d9351a03a246a245',
    property_address:address,knoxville_review:review,raw_payload:raw}
  const check=(patch={})=>read({...row,...patch},'2026-11-22')
  const evidence=check()
  assert.equal(evidence.complaint.statusDate,'2026-10-21')
  assert.equal(evidence.hearing,'2026-10-30')
  assert.equal(evidence.assessor.value,111000)
  assert.equal(evidence.caseUrl,city.source_url)
  const {HearingRecord}=load('src/app/crm/hearing-record.tsx',{})
  const html=renderToStaticMarkup(HearingRecord({evidence}))
  assert.match(html,/Published petition/)
  assert.match(html,/In Violation as of 2026-10-21/)
  assert.match(html,/Hearing outcome unverified/)
  assert.match(html,/111,000/)
  for (const change of [{case_number:'other'},{parcel_id:'other'},{source_url:city.source_url+'0'},
    {status_date:'2026-11-23'},{checked_on:'2026-11-23'}]) {
    const e=check({knoxville_review:{...review,city_record:{...city,...change}}})
    assert.ok(e.agenda)
    assert.equal(e.complaint,null)
  }
  for (const change of [{case_number:'other'},{parcel_id:'other'},{property_address:'other'},
    {appraised_value:0},{source_url:roll.source_url+'0'},{checked_on:'2026-11-23'}]) {
    assert.equal(check({raw_payload:{...raw,knox_assessor:{...roll,...change}}}).assessor,null)
  }
  const ruling = {case_number:number,parcel_id:parcel,hearing_date:review.hearing_date,
    source_url:'https://archive.org/details/public-officer-r-1744-261030',offset_seconds:94,
    action:'repair',days:90,checked_on:'2026-11-22'}
  const ruled = (patch={}) => check({raw_payload:{...raw,knoxville_oral_ruling:{...ruling,...patch}}})
  const oralHtml=renderToStaticMarkup(HearingRecord({evidence:ruled()}))
  assert.match(oralHtml,/Oral ruling/)
  assert.match(oralHtml,/Repair within 90 days/)
  assert.match(oralHtml,/Play ruling at 1:34/)
  assert.match(oralHtml,/mp4#t=94/)
  assert.match(oralHtml,/Written order not verified/)
  assert.doesNotMatch(oralHtml,/Hearing outcome unverified|Deadline|<form/)
  assert.equal(ruled({action:'repair_or_demolish'}).oral.action,'Repair or demolish')
  for (const patch of [{case_number:'other'},{parcel_id:'other'},{hearing_date:'2026-10-29'},
    {source_url:ruling.source_url+'/other'},{offset_seconds:-1},{offset_seconds:2444},{days:0},
    {action:'demolish'},{checked_on:'2026-10-29'},{checked_on:'2026-11-23'}]) {
    assert.equal(ruled(patch).oral,null)
    assert.ok(ruled(patch).agenda)
  }
  assert.equal(check({pipeline_lead_key:'legacy'}),null)
  for (const change of [{case_number:'other'},{parcel_id:'other'},{property_address:'other'},
    {source_url:'https://example.org/doc'},{status:'published_result_review'},{meeting_cancelled:true}])
    assert.equal(check({knoxville_review:{...review,...change}}),null)
  assert.equal(check({knoxville_review:{...review,document_kind:'poh_results',status:'published_result_review'}}).agenda,false)
  assert.ok(check({knoxville_review:null}).agenda)
  assert.equal(check({knoxville_review:null}).complaint,null)
})

test('only a recently reviewed matching Mt. Juliet building complaint is displayed', () => {
  const { mtJulietEvidence } = load('src/lib/mt-juliet-research.ts', {'server-only':{}, '@/lib/supabase-admin':{}})
  const review = {issue_id:123,status:'Open',finding:'reported_building_condition',source_url:'https://seeclickfix.com/issues/123',
    checked_on:new Date().toISOString().slice(0,10),reported_on:'2025-06-01',condition_excerpt:'walls are detaching',
    organization:'Mt. Juliet, TN - Codes Enforcement',reported_address:'123 Main St'}
  const row = {bot_source:'mtn_cities_codes',county:'Wilson County',raw_payload:{issue:{id:123},mt_juliet_issue_review:review},
    pipeline_lead_key:require('node:crypto').createHash('sha1').update('mtn_cities_codes|MJ-SCF-123').digest('hex')}
  assert.equal(mtJulietEvidence(row).issue,123)
  for (const change of [{status:'Archived'},{issue_id:456},{checked_on:'2000-01-01'},{finding:'other_request'}]) {
    assert.equal(mtJulietEvidence({...row, mt_review:{...review,...change}}),null)
  }
})

test('FAA overlap is research until the current aircraft, authority and transaction evidence agree', () => {
  const { aircraftAsset } = load('src/lib/aircraft-evidence.ts', {})
  const today='2026-11-23', row={full_name:'Example Inc'}, fact={source_url:'https://example.org/record',verified_on:today}
  const plane={n_number:'N123',serial:'12345',registrant:'Example Inc',identity_verified:true, registration_status:'V',
    registry_date:today,verified_on:today,registration_expires:'20280501'}
  const asset={...fact,asset_id:'N123',kind:'aircraft',description:'Documented aircraft',serial:'12345',registrant:'Example Inc'}
  const ev={subject_name:'Example Inc',assets:[asset],controller:{...fact,name:'Executor',role:'executor',authority:'verified'},
    availability:{...fact,status:'available'},liens:{...fact,status:'reviewed'},deadline:{...fact,status:'none_documented'}}
  const tag={policy:'pp-v3',qualification:'reviewed',routable:true,lane:'owner_asset',categories:['aircraft'],
    asset_evidence:ev.assets,authority_review:ev}
  const read=(p,pp,e)=>aircraftAsset(row,p,pp,e,today)
  for(const result of [read([plane],null,null),read([],tag,ev),read([plane],tag,null),
    read([{...plane,identity_verified:false}],tag,ev),read([{...plane,serial:'other'}],tag,ev),
    read([{...plane,registry_date:'2026-10-01'}],tag,ev),read([{...plane,registration_expires:'20261001'}],tag,ev),
    read([plane],{...tag,authority_review:{}},ev)]) {
    assert.equal(result.pp.routable,false); assert.equal(result.confirmed.length,0)
  }
  assert.equal(read([plane],tag,ev).confirmed.length,1)
  const prospect={...tag,routable:false,prospect:true,qualification:'qualified_prospect',registry_assets:[plane]}
  assert.equal(read([plane],prospect,null).pp.prospect,true)
  assert.equal(read([plane],prospect,null).pp.routable,false)
  assert.equal(read([{...plane,serial:'different'}],prospect,null).pp.prospect,false)
  const independent={lane:'vessel_arrest',categories:['vessel'],routable:true}
  assert.equal(read([plane],independent,null).pp,independent)
  assert.equal(read([plane],independent,null).confirmed.length,0)
  const equipment={lane:'owner_asset',categories:['equipment'],routable:true}
  assert.equal(read([plane],equipment,null).pp,equipment)
  assert.equal(read([plane],equipment,null).registryResearch,false)
  const mixed={...ev,assets:[{...asset,kind:'equipment',asset_id:'excavator-1'}]}
  const result=read([plane],{...tag,authority_review:mixed,asset_evidence:mixed.assets},mixed)
  assert.equal(result.pp.routable,true); assert.equal(result.confirmed.length,0)
  assert.deepEqual([...result.pp.categories],['equipment'])
})

test('closure-only evidence stays in research and county tax routing survives receiver overlap', () => {
  const crypto = require('node:crypto')
  const hash = value => crypto.createHash('sha1').update(value).digest('hex')
  const {churchRecord,receiverRecord,EvidenceCard}=load('src/app/crm/closure-receiver-record.tsx',{})
  const html = record => renderToStaticMarkup(React.createElement(EvidenceCard,{record}))
  const church={bot_source:'church_closure',pipeline_lead_key:hash('church_closure|Chapel|15 Main'),
    raw_payload:{source:'twk_umc_closures',church_closure:{church:'Chapel',address:'15 Main',county:'benton'},
      church_disposition_observation:{disposition:'contract_showing',checked_on:'2026-11-22',market:{asking_price:110000}},
      church_parcel_lookup:{status:'held',assessment_owner:'Unsupported'}}}
  assert.match(html(churchRecord(church)),/Under contract, showing.*Listing asking price.*110,000/)
  assert.doesNotMatch(html(churchRecord(church)),/Unsupported|href="tel:/)
  assert.doesNotMatch(html(churchRecord({...church,pipeline_lead_key:'wrong'})),/Under contract, showing/)
  const review={status:'receiver_eligibility_research',parcel:'ABC  1',sale_id:'TS23',alt_parcel:'A1',
    cases:[{address:'101 Main',warrant:'123',hearing_listed:'2026-12-10'}],roster_date:'2026-11-13',
    property_review:{parcel:'ABC  1',status:'matched_county_bill',owner_status:'trustee_primary_owner',tax_roll_owner:'Roll Owner'},
    sale_history:[{outcome:'historical_purchase',historical_buyer:'Former Buyer',printed_unit:'74'}]}
  const tax={bot_source:'shelby_tax_sale',trustee_sale_date:'2027-04-13',pipeline_lead_key:hash('shelby_tax_sale|TS23|A1'),
    raw_payload:{sale_id:'TS23',parcel:'ABC  1',alt_parcel:'A1',shelby_receiver_review:review}}
  const card=html(receiverRecord(tax))
  assert.match(card,/Advertised county tax-sale date.*2027-04-13/)
  assert.match(card,/Listed court hearing.*2026-12-10/)
  assert.match(card,/Owner on county tax bill.*Roll Owner.*Printed unit.*74.*Historical buyer.*Former Buyer/)
  assert.equal(churchRecord(tax),null)
  for(const delta of [{status:'no_current_roster_match'},{parcel:'other'},{sale_id:'other'},{cases:[]}]) {
    assert.equal(receiverRecord({...tax,raw_payload:{...tax.raw_payload,shelby_receiver_review:{...review,...delta}}}),null)
  }
})
