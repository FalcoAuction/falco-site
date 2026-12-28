// One seeded database for the signed-in smoke tests. Every person, address,
// phone number, firm contact and figure here is invented: 555-01xx numbers are
// reserved for fiction and 37000 is not a ZIP code. The one real name is the
// firm slug, because the firms themselves live in src/lib/auction-firms.
// Dates are set from `now` so the same states hold on any day the suite runs.
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const NAMES = ['clean', 'noValue', 'rejected', 'held', 'twin', 'twinOptedOut', 'flagged', 'routed', 'estate', 'tax', 'code', 'loanEstimate', 'noticeHold', 'worked', 'pilot']
const LEAD = Object.fromEntries(NAMES.map((name, i) => [name, {
  name, id: id(i + 1), slug: `smoke-${name.toLowerCase()}`, liveId: `live-${name.toLowerCase()}`, phone: `61555501${10 + i}`,
  address: `${101 + i} ${name[0].toUpperCase()}${name.slice(1).toLowerCase()}smoke Lane, Testville, TN 37000`, owner: `${name.toUpperCase()} TESTOWNER`,
}]))
// The same house written two ways, so the two records are one row and one opt-out covers both.
LEAD.twin.address = '4 Twinsmoke Street, Testville, TN 37000'
LEAD.twinOptedOut.address = '4 TWINSMOKE ST'

/** What each seeded lead is, in the words a failure message uses. */
const STATE = {
  clean: 'a foreclosure lead with a sale date in range and full proof',
  noValue: 'a foreclosure lead with no value on file',
  rejected: 'a rejected record',
  held: 'a lead on a probate contact hold',
  twin: 'a house whose other record opted out',
  twinOptedOut: 'the opted-out record of that house',
  flagged: 'a do-not-call lead',
  routed: 'a lead routed to a firm and accepted',
  estate: 'an estate lead',
  tax: 'a tax sale lead',
  code: 'a ranked city code case',
  loanEstimate: 'a lead with only an original loan amount and date',
  noticeHold: 'a lead whose sale notice is under review',
  worked: 'a lead with an open follow-up',
  pilot: 'a lead with a reviewed pilot card',
}
const FIRM = 'parks'
// Notes typed on the lead, the routing and the outcome log. None may reach the firm scorecard.
const PRIVATE = { routingNote: 'Smokeprivate routing note for the firm', outcomeNote: 'Smokeprivate outcome note', eventNote: 'Smokeprivate event note', adminNote: 'Smokeprivate admin note' }

// The shared review card (src/lib/pilot-review.ts), first-trace lane.
const pilotCard = (day) => {
  const source = { label: 'County tax bill', url: 'https://example.test/bill', date: day(-3) }
  return { version: 'pilot-review-1', lane: 'pre_foreclosure', route: 'first_trace_review', route_reason: 'Advertised sale and the owner is on the tax bill.',
    owner_group_key: 'tn|davidson|P:PILOT TESTOWNER', property_key: 'tn|davidson|p:smoke0015',
    event: { what: 'Trustee sale advertised', status: 'active', checked_on: day(-3), source },
    asset: { description: 'Home', parcel: 'SMOKE 0015', address: LEAD.pilot.address, tie: 'Deed of trust on this parcel', source },
    decider: { name: LEAD.pilot.owner, role: 'owner of record', basis: 'county tax bill', verified: true, source },
    economics: { deadline: day(20), deadline_kind: 'trustee sale', value: 210000, value_basis: 'assessment / ratio', value_is_estimate: true, value_source: source,
      known_debt: [{ kind: 'mortgage_original', amount: 150000, as_of: '2018-05-01', source, note: '' }], unknowns: ['payoff'] },
    availability: { evidence: 'No transfer found', checked_on: day(-3), conflicts: [], first_call_question: 'Has the lender quoted a reinstatement?', verify_next: [] },
    reviewed_by: 'lane_bot', reviewed_at: new Date().toISOString() }
}

/** Every table the CRM pages read. The nightly ranking skips rejected records, so the ranked
 *  list here does too; `rankRejected` puts the record on it, as if the ranking had let it through. */
function tables(now = new Date(), { rankRejected = false } = {}) {
  const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(now.getTime() + n * 86_400_000))
  const at = (hours) => new Date(now.getTime() + hours * 3_600_000).toISOString()
  const over = {
    noValue: { property_value: null, mortgage_balance: null },
    rejected: { staging_status: 'rejected' },
    estate: { distress_type: 'ESTATE', bot_source: 'court_notices', trustee_sale_date: null, fit: 'Estate' },
    tax: { distress_type: 'TAX_SALE', bot_source: 'tax_sale_notices', trustee_sale_date: day(9), fit: 'Tax sale' },
    code: { distress_type: 'CODE_VIOLATION', bot_source: 'memphis_codes', county: 'shelby', trustee_sale_date: null, fit: 'Code violation', raw_payload: { memphis_311: { INCIDENT_NUMBER: '123' } } },
    loanEstimate: { mortgage_balance: null, raw_payload: { original_principal: 200000, trust_date: '2016-12-26' } },
    pilot: { raw_payload: { pilot_review: pilotCard(day) } },
    routed: { email: 'routed.owner@example.test' },
    flagged: { email: 'flagged.owner@example.test' },
    twin: { email: 'twin.owner@example.test' },
    held: { email: 'held.owner@example.test', raw_payload: { probate_review: { contact_hold: true } } },
    clean: { email: 'clean.owner@example.test', admin_notes: PRIVATE.adminNote, property_value_source: 'metro_parcel', property_value_as_of: day(-30) },
  }
  const staged = NAMES.map((n) => {
    const l = LEAD[n], { fit, ...o } = over[n] ?? {}
    return { id: l.id, pipeline_lead_key: l.slug, bot_source: 'tn_public_notice', staged_at: at(-240), staging_status: 'pending', distress_type: 'PRE_FORECLOSURE', county: 'davidson',
      property_address: l.address, full_name: l.owner, owner_name_records: l.owner, email: null, phone: l.phone, alternate_phones: [], property_value: 300000, property_value_source: null,
      property_value_as_of: null, mortgage_balance: 100000, trustee_sale_date: day(20), admin_notes: null, source_url: null, year_built: 1988, phone_metadata: {}, raw_payload: {},
      mackie_notice_hold: null, herald_elapsed_sale_date: null, nashville_code_disposition: null, parcel_key: null, ...o }
  })
  const fitOf = (n) => over[n]?.fit ?? 'Foreclosure'
  const live = staged.map((s, i) => ({ ...s, id: LEAD[NAMES[i]].liveId, source: 'bot', sale_date_last_seen_at: at(-2),
    social_post_id: null, submitted_at: at(-240),
    phone_metadata: ['twinOptedOut', 'flagged'].includes(NAMES[i]) ? { dnc: true } : NAMES[i] === 'noticeHold' ? { trustee_notice_review: { reason: 'stale_notice' } } : {} }))
  const ranked = staged.map((s, i) => ({ captured_on: day(0), rank: i + 1, staging_id: s.id, bot_source: s.bot_source, distress_type: s.distress_type, county: s.county,
    property_address: s.property_address, owner_name: s.owner_name_records, property_value: s.property_value ?? 0, expected_fee: 0, fit_label: fitOf(NAMES[i]), score: 100 - i,
    sale_date: s.trustee_sale_date, contact: null })).filter((r) => rankRejected || r.staging_id !== LEAD.rejected.id)
  const routing = { id: 'routing-1', staging_id: LEAD.routed.id, firm_slug: FIRM, firm_name: 'Parks Auction', note: PRIVATE.routingNote, routed_by: 'operator', routed_at: at(-72),
    outcome: 'accepted', outcome_note: PRIVATE.outcomeNote, outcome_by: 'firm', outcome_at: at(-60), respond_hours: 48, respond_by: at(-24), pass_reason: null }
  const run = (bot_source, hours, notes = null, status = 'ok') => ({ id: `${bot_source}-${hours}`, bot_source, status, started_at: at(-hours), finished_at: at(-hours + 0.1), notes })
  return {
    homeowner_requests_staging: staged,
    homeowner_requests: live,
    lead_opportunities: [{ captured_on: day(0) }],
    crm_visible_opportunities: ranked,
    dialer_lead_workflow: [
      { listing_slug: LEAD.worked.slug, status: 'attempting_contact', next_action: 'call', next_action_at: at(-1), last_contact_at: at(-26), summary_notes: 'Call back after work', updated_at: at(-26) },
      { listing_slug: LEAD.rejected.slug, status: 'attempting_contact', next_action: 'call', next_action_at: at(-2), last_contact_at: at(-30), summary_notes: 'Worked before it was rejected', updated_at: at(-30) },
      { listing_slug: LEAD.clean.slug, status: 'new', next_action: 'none', next_action_at: null, last_contact_at: null, summary_notes: '', updated_at: at(-200) },
    ],
    dialer_activities: [{ id: 'activity-1', listing_slug: LEAD.worked.slug, occurred_at: at(-26), channel: 'call', outcome: 'no_answer', notes: 'Left no message', next_action: 'call', next_action_at: at(-1),
      created_by: 'operator', created_at: at(-26) }],
    sms_messages: [], sms_outreach_state: [], crm_calls: [],
    lead_partner_routings: [routing],
    lead_partner_events: [
      { id: 'event-1', routing_id: routing.id, firm_slug: FIRM, staging_id: LEAD.routed.id, kind: 'spoke_to_owner', event_date: day(-2), amount: null, note: PRIVATE.eventNote, recorded_via: 'operator', recorded_by: 'operator', corrects: null, created_at: at(-48) },
      { id: 'event-2', routing_id: routing.id, firm_slug: FIRM, staging_id: LEAD.routed.id, kind: 'agreement_signed', event_date: day(-1), amount: null, note: '', recorded_via: 'operator', recorded_by: 'operator', corrects: null, created_at: at(-20) },
    ],
    lead_partner_answer_history: [{ id: 'history-1', routing_id: routing.id, firm_slug: FIRM, outcome: 'passed', pass_reason: 'too_far', outcome_by: 'firm', outcome_at: at(-66), respond_hours: 48, respond_by: at(-24), changed_to: 'accepted', replaced_at: at(-60) }],
    lead_field_provenance: [
      { lead_id: LEAD.clean.liveId, field_name: 'owner_name_records', value: LEAD.clean.owner, source: 'metro_parcel', fetched_at: at(-100) },
      { lead_id: LEAD.clean.liveId, field_name: 'property_value', value: '300000', source: 'metro_parcel', fetched_at: at(-100) },
    ],
    sale_date_events: [{ staging_id: LEAD.clean.id, kind: 'moved', old_date: day(10), new_date: day(20), source: 'tn_public_notice', seen_at: at(-30) }],
    foreclosure_results: [], trustee_deeds: [],
    bot_run_health: [
      run('bot_health_monitor', 3), run('morning_brief', 5), run('pipeline_watch', 4, { gates: [] }), run('sale_date_watch', 6),
      run('db_backup', 30, { tables: 41, rows: 120000, bytes: 52_428_800, drill: 'passed', skipped: [] }),
      run('source_timing', 8, { v: 1, window: { days: 30, from: day(-30), to: day(0) }, min_sample: 5, ranked_days: 12, no_event_date: ['smoke_undated_source'],
        sources: { tn_public_notice: { event: 'notice first printed', n: 40, none: 2, skipped: 1, p50: 1, p90: 4, rn: 9, r50: 0, r90: 2 }, smoke_undated_source: { event: null, n: 0, none: 11, skipped: 0, p50: null, p90: null } } }),
      // Two runs of one rotating scanner with the position each saved (ids and counts only): scan-coverage.tsx.
      run('owner_classifier', 2, { scan: { after: '80000000-0000-4000-8000-000000000000', at_end: false, read: 4750, passed: 4750, written: 500, cycle_rows: null, last_cycle_rows: null, new_read: 250, new_passed: 250 } }),
      run('owner_classifier', 14, { scan: { after: '66666666-0000-4000-8000-000000000000', at_end: false, read: 5000, passed: 5000, written: 40, cycle_rows: null, last_cycle_rows: null, new_read: 0, new_passed: 0 } }),
    ],
    lead_quality_daily: [{ captured_on: day(0), bot_source: 'tn_public_notice', total: 14, launch_ready: 9, reasons: { no_phone: 3, no_value: 2 } }, { captured_on: day(-7), bot_source: 'tn_public_notice', total: 12, launch_ready: 7, reasons: {} }],
    crm_today_snapshot: [],
    crm_today_feedback: [
      { lead_id: LEAD.clean.id, pipeline_lead_key: LEAD.clean.slug, day: day(0), verdict: 'worked', reason: null, note: 'spoke with the owner', card_position: 1, created_at: at(-1) },
      { lead_id: LEAD.tax.id, pipeline_lead_key: LEAD.tax.slug, day: day(-2), verdict: 'wrong', reason: 'bad_value', note: '', card_position: 2, created_at: at(-50) },
    ],
    crm_brain_runs: [
      { id: 2, kind: 'ranking', day: day(0), output: { headline: 'Smoke headline for the morning ranking', ranked: [{ lead_id: LEAD.clean.id, rank: 1, why: 'Sale in 20 days and the owner is confirmed', by: 'model' }],
        leads: { [LEAD.clean.id]: { address: LEAD.clean.address, county: 'davidson', lane: 'foreclosure', deadline: day(20), days_left: 20 } }, not_sent: 0, changes: { first_run: true } } },
    ],
    pretrace_context_state: [{ singleton: true, generation: 7 }],
    outreach_contacts: [{ id: 'contact-1', kind: 'auction_firm', source: 'partner_contact', source_ref: `${FIRM}:smoke`, org_name: 'Parks Auction', person_name: 'Smoke Firmcontact', title: 'Broker', email: 'firm.contact@example.test',
      phone: '6155550190', mail_city: 'Testville', county: 'Rutherford', meta: {} }],
    outreach_sends: [], outreach_suppressions: [], landlord_portfolios: [],
    partner_desk_firms: [{ firm_slug: FIRM, enabled: true }], partner_desk_links: [],
    social_interactions: [],
    social_posts: [{ id: 'post-1', media_type: 'video', media_url: 'https://media.example.test/smoke.mp4', storage_path: null, caption: 'Smoke caption for a queued video', to_instagram: true, to_facebook: true,
      is_ai_generated: false, ig_trial: false, scheduled_at: at(30), status: 'scheduled', ig_container_id: null, ig_media_id: null, fb_post_id: null, attempts: 0, error: null, published_at: null,
      created_at: at(-5), updated_at: at(-5), video_id: 'smoke-video', video_tags: null }],
    social_metrics: [], social_growth_reports: [], social_video_visits: [{ post_id: 'post-1', day: day(-1), visits: 3 }],
    general_inquiries: [{ id: 'inquiry-1', social_post_id: null, submitted_at: at(-90) }],
  }
}

/** What the database functions a page calls return. crm_access_summary() (the access log card on
 *  Data health): invented counts and paths, no real client. */
function answers(now = new Date()) {
  const at = (hours) => new Date(now.getTime() + hours * 3_600_000).toISOString()
  return { crm_access_summary: { since: at(-200), refused_24h: 3, refused_7d: 12, clients_24h: 1, clients_7d: 4, last_refused_at: at(-2),
    top_paths: [{ path: '/crm/leads', n: 7 }, { path: '/api/crm/calls', n: 5 }], sign_ins: [at(-3), at(-27)], signed_in_clients_7d: 1, refused_day_cap: 300 } }
}

/** The Central month the routed lead was sent in, "2026-12", as the scorecard counts it. */
const routedMonth = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(now.getTime() - 72 * 3_600_000)).slice(0, 7)

module.exports = { tables, answers, LEAD, NAMES, STATE, FIRM, PRIVATE, routedMonth }
