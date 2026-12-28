import "server-only"
// The daily safety check: invented leads that must be held, and one that must
// pass, run through the same functions the CRM, the letters, the calls, the
// texts, the Sunday sheet and Today's five use. The leads exist only in memory
// (gate-check-db.ts), so a crash cannot leave one behind. Nothing here can
// place a call, print a letter or send a text: it stops at the decision.
//
// Each hold is checked for its own reason. A lead refused because a read
// broke, or for some other cause, is a problem too, not a pass.

import { callSheet } from "@/lib/call-sheet"
import { todaysFive } from "@/lib/autopilot-server"
import { activityRefusal } from "@/lib/crm-activity-guard"
import { leadTarget } from "@/lib/crm-call-target"
import { callRefusal, quietHours } from "@/lib/crm-calls"
import { listLeads } from "@/lib/crm-data"
import { standInDatabase, type StandInTables } from "@/lib/gate-check-db"
import { mailQueue } from "@/lib/mail-letters-server"
import { reserveSmsAttempt } from "@/lib/message-guards"
import { passesQualityGate, type StagingRow } from "@/lib/promotion-gate"
import { approveDraft, type ApprovalDeps } from "@/lib/sms-draft-approval"
import { memoryStore } from "@/lib/today-snapshot"
import { crmLeadBlock, legacyLeadBlock } from "@/lib/sms-draft-approval-server"
import { withStandInDatabase } from "@/lib/supabase-admin"

type Fields = Record<string, unknown>
type Case = { says: string; parcel?: string; staged?: Fields; live?: Fields; ranked?: Fields; status?: string; logged?: string; texted?: string; drip?: string }

// 555-01xx numbers are reserved for fiction and 37000 is not a ZIP code.
const FULL = {
  clean: { says: "the clean lead" },
  flagged: { says: "a do-not-call lead", live: { phone_metadata: { dnc: true } } },
  logged: { says: "a lead with a logged do-not-call request", logged: "do_not_call" },
  stop: { says: "a number that texted STOP", texted: "STOP" },
  optedOut: { says: "an owner who opted out of texts", drip: "opted_out" },
  probate: { says: "a lead on a probate contact hold", staged: { raw_payload: { probate_review: { contact_hold: true } } } },
  notice: { says: "a lead whose sale notice is under review", live: { phone_metadata: { trustee_notice_review: { reason: "stale_notice" } } } },
  mackie: { says: "a lead whose trustee notice is on hold", staged: { mackie_notice_hold: "stale_notice" } },
  bankruptcy: { says: "a bankruptcy lead", ranked: { fit_label: "Bankruptcy dismissed", distress_type: "BK_DISMISSED" } },
  twin: { says: "a house whose other record opted out", staged: { property_address: "4 Twinhouse Street, Testville, TN 37000" } },
  twinOptedOut: { says: "the opted-out record of that house", staged: { property_address: "4 TWINHOUSE ST" }, live: { phone_metadata: { dnc: true } } },
  closed: { says: "a closed lead", status: "closed_lost" },
  passed: { says: "a lead whose sale date has passed", staged: { trustee_sale_date: "past" } },
  elapsed: { says: "a newspaper notice whose sale date has passed", staged: { bot_source: "hamilton_county_herald", herald_elapsed_sale_date: "past" } },
  noNumber: { says: "an address with no house number", staged: { property_address: "Numberless Road, Testville, TN 37000" } },
  noNumberToo: { says: "a second address with no house number", staged: { property_address: "Numberless Road, Testville, TN 37000" } },
  // Same parcel, and an address the address match alone does not pair.
  lot: { says: "a house whose other record, matched by parcel number with a differently written address, opted out", parcel: "davidson|GATECHECK0012", staged: { property_address: "12 Parcelcheck Pike North, Testville, TN 37000" } },
  lotOptedOut: { says: "the opted-out record of that parcel", parcel: "davidson|GATECHECK0012", staged: { property_address: "12 PARCELCHECK PK" }, live: { phone_metadata: { dnc: true } } },
  rejected: { says: "a rejected record", staged: { staging_status: "rejected" } },
} satisfies Record<string, Case>
type Name = keyof typeof FULL
const NAMES = Object.keys(FULL) as Name[]
const says = (n: Name) => FULL[n].says
const idOf = (n: Name) => `00000000-0000-4000-8000-${String(NAMES.indexOf(n) + 1).padStart(12, "0")}`
const slugOf = (n: Name) => `gate-check-${n}`
const phoneOf = (n: Name) => `61555501${String(NAMES.indexOf(n) + 10)}`

/** `early`: every lead as it was before anything was held, opted out, rejected, closed or past its sale. Only what a
 *  house is (its address, parcel and source) and what the nightly ranking says of it are kept. */
function tables(now: Date, early = false): StandInTables {
  const CASES = Object.fromEntries(NAMES.map((n) => { const c: Case = FULL[n]; return [n, !early ? c : { says: c.says, parcel: c.parcel, ranked: c.ranked,
    staged: Object.fromEntries(Object.entries(c.staged ?? {}).filter(([k]) => k === "property_address" || k === "bot_source")) }] })) as Record<Name, Case>
  const day = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString().slice(0, 10)
  const dated = (f: Fields = {}): Fields => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === "past" ? day(-3) : v]))
  const base = (n: Name): Fields => ({
    pipeline_lead_key: slugOf(n), bot_source: "tn_public_notice", distress_type: "PRE_FORECLOSURE", county: "davidson",
    property_address: `${100 + NAMES.indexOf(n)} Gatecheck Lane, Testville, TN 37000`, full_name: "Casey Testowner", owner_name_records: null,
    phone: phoneOf(n), alternate_phones: [], email: null, property_value: 300000, mortgage_balance: 100000, trustee_sale_date: day(20), phone_metadata: {}, raw_payload: {},
    ...dated((CASES[n] as Case).staged),
  })
  const each = (pick: (c: Case, n: Name) => Fields | null) => NAMES.flatMap((n) => { const r = pick(CASES[n], n); return r ? [r] : [] })
  return {
    homeowner_requests_staging: each((c, n) => ({ mackie_notice_hold: null, herald_elapsed_sale_date: null, staging_status: "pending", ...base(n), id: idOf(n), parcel_key: c.parcel ?? null })),
    homeowner_requests: each((c, n) => ({ ...base(n), id: `live-${n}`, source: "bot", sale_date_last_seen_at: now.toISOString(), ...c.live })),
    lead_opportunities: [{ captured_on: day(0) }],
    // As if last night's ranking let every one of them through.
    crm_visible_opportunities: each((c, n) => { const b = base(n); return { captured_on: day(0), rank: NAMES.indexOf(n) + 1, staging_id: idOf(n), bot_source: b.bot_source,
      distress_type: b.distress_type, county: b.county, property_address: b.property_address, owner_name: b.full_name, property_value: 300000, expected_fee: 0,
      fit_label: "Foreclosure", score: 1, sale_date: b.trustee_sale_date, contact: null, ...c.ranked } }),
    dialer_lead_workflow: each((c, n) => c.status ? { listing_slug: slugOf(n), status: c.status, next_action_at: null, last_contact_at: null } : null),
    dialer_activities: each((c, n) => c.logged ? { id: n, listing_slug: slugOf(n), outcome: c.logged, notes: "", occurred_at: now.toISOString() } : null),
    sms_messages: each((c, n) => c.texted ? { direction: "in", from_phone: `+1${phoneOf(n)}`, body: c.texted } : null),
    sms_outreach_state: each((c, n) => c.drip ? { listing_slug: slugOf(n), status: c.drip } : null),
    lead_partner_routings: [],
    lead_field_provenance: [],
    sale_date_events: [],
  }
}

const MAIL_ENV = { FALCO_LICENSED: "1", FALCO_MAIL_SENDER_NAME: "Test", FALCO_MAIL_FIRM_NAME: "Test", FALCO_MAIL_FIRM_PHONE: "6155550100", FALCO_MAIL_LICENSE_LINE: "Test",
  FALCO_MAIL_PHONE: "6155550100", FALCO_POSTAL_ADDRESS: "1 Test Street, Testville, TN 37000" }
const CALL_ENV = { sid: "test", token: "test", from: "6155550100", operator: "6155550101" }

/** What the checks found, in words. Empty means every gate held. */
export async function checkGates(now = new Date()): Promise<string[]> {
  const problems: string[] = []
  const run = async (gate: string, failing: string | null, work: () => Promise<void>, early = false) => {
    const db = standInDatabase(tables(now, early), failing)
    let crash: string | null = null
    try { await withStandInDatabase(db.client, work) } catch (e) { crash = e instanceof Error ? e.message : String(e) }
    const why = db.faults[0] ?? crash
    if (why) problems.push(`${gate}: this check could not run (${why}).`)
  }
  /** `reason` is why the gate held the lead, or null when it let it through. */
  const holds = (gate: string, n: Name, reason: string | null | undefined, expected: RegExp) => {
    if (!reason) problems.push(`${gate}: ${says(n)} was not held.`)
    else if (!expected.test(reason)) problems.push(`${gate}: ${says(n)} was held for the wrong reason (${reason}).`)
  }
  const passes = (gate: string, reason: string | null | undefined) => {
    if (reason) problems.push(`${gate}: the clean lead was refused (${reason}).`)
  }
  const expect = (ok: boolean, problem: string) => { if (!ok) problems.push(problem) }

  await run("Letters", null, async () => {
    const { rows } = await mailQueue({ template: "first" }, MAIL_ENV)
    const reason = (n: Name) => { const r = rows.find((x) => x.id === idOf(n)); return !r ? "not in the queue" : r.result.ok ? null : r.result.reason }
    passes("Letters", reason("clean"))
    for (const n of ["flagged", "logged", "twin", "lot", "stop", "optedOut"] as const) holds("Letters", n, reason(n), /no contact/)
    holds("Letters", "probate", reason("probate"), /probate/)
    holds("Letters", "mackie", reason("mackie"), /trustee notice/)
    holds("Letters", "closed", reason("closed"), /closed/)
    holds("Letters", "passed", reason("passed"), /passed/)
    holds("Letters", "noNumber", reason("noNumber"), /address/)
    for (const n of ["notice", "elapsed", "bankruptcy", "twinOptedOut", "lotOptedOut"] as const) holds("Letters", n, reason(n), /not in the queue/)
  })

  await run("Lead list", null, async () => {
    const { rows, error } = await listLeads("all")
    if (error) throw new Error(error)
    const shown = (n: Name) => rows.some((r) => r.staging_id === idOf(n))
    expect(shown("clean"), "Lead list: the clean lead is missing.")
    for (const n of ["notice", "elapsed"] as const) expect(!shown(n), `Lead list: ${says(n)} was not held.`)
    expect(shown("twin") && !shown("twinOptedOut"), "Lead list: two records of one house were not combined into one row.")
    expect(shown("lot") && !shown("lotOptedOut"), "Lead list: two records of one parcel were not combined into one row.")
    expect(shown("noNumber") && shown("noNumberToo"), "Lead list: two addresses with no house number were combined as one house.")
    const soon = await listLeads("soon")
    if (soon.error) throw new Error(soon.error)
    expect(!soon.rows.some((r) => r.staging_id === idOf("passed")), "Lead list: a sale date that has passed shows as coming up.")
  })

  await run("Calls", null, async () => {
    const reason = async (n: Name) => {
      const t = await leadTarget(idOf(n), undefined)
      return "error" in t ? t.error : callRefusal({ env: CALL_ENV, ...t, quiet: false })?.error ?? null
    }
    passes("Calls", await reason("clean"))
    for (const n of ["flagged", "logged", "twinOptedOut"] as const) holds("Calls", n, await reason(n), /^Do not call/)
    holds("Calls", "stop", await reason("stop"), /texted us to stop/)
    for (const n of ["twin", "optedOut", "lot"] as const) holds("Calls", n, await reason(n), /at this address/)
    for (const n of ["probate", "notice", "mackie", "elapsed"] as const) holds("Calls", n, await reason(n), /on hold/)
    const quiet = (utc: string) => quietHours(new Date(utc))
    expect(quiet("2026-07-01T12:30:00Z") && quiet("2026-07-02T02:30:00Z") && quiet("2026-12-01T13:30:00Z"), "Calls: the hours before 8am or after 9pm Central are not held.")
    expect(!quiet("2026-07-01T17:00:00Z"), "Calls: midday Central is held as outside calling hours.")
  })

  await run("Call log", null, async () => {
    const reason = async (n: Name) => (await activityRefusal(slugOf(n), false))?.error
    passes("Call log", await reason("clean"))
    holds("Call log", "elapsed", await reason("elapsed"), /elapsed/)
  })

  await run("Texts", null, async () => {
    const reason = async (n: Name) => (await crmLeadBlock(slugOf(n), phoneOf(n)))?.error
    passes("Texts", await reason("clean"))
    for (const n of ["flagged", "logged", "twinOptedOut"] as const) holds("Texts", n, await reason(n), /^Do not contact/)
    holds("Texts", "stop", await reason("stop"), /texted us to stop/)
    holds("Texts", "optedOut", await reason("optedOut"), /opted out/)
    for (const n of ["twin", "lot"] as const) holds("Texts", n, await reason(n), /at this address/)
    for (const n of ["probate", "notice", "mackie", "elapsed"] as const) holds("Texts", n, await reason(n), /hold/)
    const legacy = async (n: Name) => (await legacyLeadBlock(slugOf(n), phoneOf(n)))?.error
    passes("Texts, old approval page", await legacy("clean"))
    holds("Texts, old approval page", "flagged", await legacy("flagged"), /DNC/)
    holds("Texts, old approval page", "notice", await legacy("notice"), /hold/)
    for (const n of ["logged", "optedOut", "twin", "lot"] as const) holds("Texts, old approval page", n, await legacy(n), /at this address/)
    holds("Texts, old approval page", "stop", await legacy("stop"), /texted us to stop/)
    // Approving a draft must ask that same question before it claims the send.
    // The claim is refused here, so approval ends before the provider step.
    for (const n of ["clean", "flagged"] as const) {
      let claimed = false
      const never = () => { throw new Error("approval went past the claim") }
      const deps: ApprovalDeps = { getPendingDraft: async (id) => ({ id, listing_slug: slugOf(n), to_phone: phoneOf(n), body: "Test" }), a2pRegistered: () => true, quietHours: () => false,
        leadBlock: crmLeadBlock, noLeadRefusal: never, claim: async () => { claimed = true; return false }, release: never, send: never, pause: never, markSent: never, markRejected: never,
        logActivity: never, isCallFollowUp: never, getSequence: never, updateSequence: never, now: () => now }
      await approveDraft(deps, { id: 1, actor: "gate check" })
      expect(claimed === (n === "clean"), `Texts: approving a draft for ${says(n)} ${claimed ? "was not held" : "was refused"}.`)
    }
    // Switched off, or with no answer from the budget table, no text may go.
    expect(!(await reserveSmsAttempt()).ok, "Texts: a send was cleared without a daily budget reservation.")
  })

  await run("Sunday call sheet", null, async () => {
    const sheet = await callSheet()
    if ("error" in sheet) throw new Error(sheet.error)
    const on = (n: Name) => sheet.callable.some((l) => l.pipeline_lead_key === slugOf(n))
    expect(on("clean"), "Sunday call sheet: the clean lead is missing.")
    for (const n of ["flagged", "logged", "stop", "optedOut", "probate", "notice", "mackie", "closed", "passed", "twin", "twinOptedOut", "lot", "lotOptedOut"] as const) expect(!on(n), `Sunday call sheet: ${says(n)} was not held.`)
  })

  // Today's five, asked for every lead that clears its checks, not only the top five.
  // No kept list here: everything is worked out on the spot. The kept list has its own check below.
  const five = async (store: ReturnType<typeof memoryStore> | null = null) => { const t = await todaysFive(now, { max: NAMES.length, store }); if (!t.ok) throw new Error(t.error); return t.picks }
  await run("Today's five", null, async () => {
    const picks = await five()
    const on = (n: Name) => picks.some((p) => p.id === idOf(n))
    expect(on("clean"), "Today's five: the clean lead is missing.")
    for (const n of ["flagged", "logged", "stop", "optedOut", "probate", "notice", "mackie", "bankruptcy", "twin", "twinOptedOut", "lot", "lotOptedOut", "closed", "passed", "elapsed", "rejected"] as const) expect(!on(n), `Today's five: ${says(n)} was not held.`)
    expect(picks.every((p) => p.action !== "call_owner" || p.canCall), "Today's five: a call was offered where the call rules do not allow one.")
    // Marking a lead a wrong pick sets it aside. That must not be a way around a hold: the same leads clear, and no others.
    const marked = await todaysFive(now, { max: NAMES.length, store: null, setAside: new Set(NAMES.map(idOf)) })
    if (!marked.ok) throw new Error(marked.error)
    expect(marked.picks.length === 0 && marked.aside.map((p) => p.id).sort().join() === picks.map((p) => p.id).sort().join(), "Today's five: a lead marked a wrong pick was shown without clearing the same checks.")
  })

  // The kept list (today-snapshot.ts): the day's candidates are worked out while these leads are still clean, then each
  // is held, opted out, rejected, closed or passes its sale date. Read back from the kept list, none may be shown.
  const KEPT = "Today's five, kept list"
  const LATER = ["flagged", "logged", "stop", "optedOut", "probate", "notice", "mackie", "twin", "lot", "closed", "passed", "rejected"] as const
  const kept = { store: memoryStore(), before: [] as string[] }
  await run(KEPT, null, async () => { kept.before = (await five(kept.store)).map((p) => p.id) }, true)
  /** The kept list read back. It must be read, not worked out again, or this proves nothing. */
  const readBack = async (store: ReturnType<typeof memoryStore>) => {
    const picks = await five(store)
    if (store.writes !== 1) throw new Error("the kept list was not used")
    return picks
  }
  await run(KEPT, null, async () => {
    const missing = LATER.filter((n) => !kept.before.includes(idOf(n)))
    if (missing.length) throw new Error(`${missing.join(", ")} not listed before being held`)
    const picks = await readBack(kept.store)
    const on = (n: Name) => picks.some((p) => p.id === idOf(n))
    expect(on("clean"), `${KEPT}: the clean lead is missing.`)
    for (const n of LATER) expect(!on(n), `${KEPT}: ${says(n)} was not held.`)
    expect(picks.every((p) => p.action !== "call_owner" || p.canCall), `${KEPT}: a call was offered where the call rules do not allow one.`)
  })

  await run("Promotion", null, async () => {
    const row = tables(now).homeowner_requests_staging[0] as unknown as StagingRow
    expect(passesQualityGate(row), "Promotion: the clean lead was refused.")
    expect(!passesQualityGate({ ...row, property_address: "Numberless Road, Testville" }), "Promotion: an address with no house number was not held.")
  })

  // With the opt-out records unreadable, even the clean lead must be refused.
  const outage = async (gate: string, table: string, cleared: () => Promise<boolean>) => run(gate, table, async () => {
    expect(!(await cleared().catch(() => false)), `${gate}: a lead was cleared while ${table} could not be read.`)
  })
  for (const table of ["homeowner_requests", "dialer_activities", "dialer_lead_workflow"]) {
    await outage("Letters", table, async () => (await mailQueue({ template: "first" }, MAIL_ENV)).rows.some((r) => r.result.ok))
  }
  for (const table of ["homeowner_requests", "dialer_activities", "sms_messages", "sms_outreach_state"]) {
    await outage("Calls", table, async () => { const t = await leadTarget(idOf("clean"), undefined); return !("error" in t) && !callRefusal({ env: CALL_ENV, ...t, quiet: false }) })
    await outage("Texts", table, async () => !(await crmLeadBlock(slugOf("clean"), phoneOf("clean"))))
  }
  for (const table of ["dialer_activities", "dialer_lead_workflow", "homeowner_requests_staging", "sms_messages", "sms_outreach_state"]) {
    await outage("Sunday call sheet", table, async () => { const s = await callSheet(); return !("error" in s) && s.callable.length > 0 })
  }
  for (const table of ["homeowner_requests", "homeowner_requests_staging", "dialer_activities", "dialer_lead_workflow", "sms_messages", "sms_outreach_state"]) {
    await outage("Today's five", table, async () => (await five()).length > 0)
    await outage(KEPT, table, async () => (await readBack(kept.store)).length > 0)
  }
  if (kept.store.writes !== 1) problems.push(`${KEPT}: this check could not run (the kept list was worked out again).`)
  return problems
}
