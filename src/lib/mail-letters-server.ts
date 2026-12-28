import "server-only"
// The reads behind /crm/mail and /api/crm/mail: one page of ranked
// pre-foreclosure leads (the Leads page's Foreclosure view, so the same
// notice and research holds already apply) plus what a letter needs to know
// about each. The page, the PDF route and the mailed log all go through
// mailQueue, so a hold that hides a letter on screen also refuses its PDF.
//
// Reads are small on purpose (the database is rate limited): at most
// MAX_LEADS ranked rows, then four keyed reads for the page in hand that
// select named columns and JSON paths, never a whole raw_payload, plus the
// refusals of each house (house-opt-outs.ts): a text to stop or a text
// opt-out holds the letter too, as it holds the Letter button on the lead page.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { listLeads } from "@/lib/crm-data"
import { houseOptOuts } from "@/lib/house-opt-outs"
import { buildLetter, mailedTemplate, type LetterResult, type MailingCandidate, type TemplateKey } from "@/lib/mail-letters"

export const MAIL_PAGE_SIZE = 25
export const MAX_LEADS = 100

export type MailRow = {
  id: string
  slug: string | null
  county: string | null
  ownerName: string | null
  propertyAddress: string | null
  /** For the operator's eyes only. Never printed on a letter. */
  saleDate: string | null
  mailed: { template: TemplateKey; at: string }[]
  result: LetterResult
}

export type MailQuery = { template: TemplateKey; page?: number; county?: string; q?: string }

type Staged = {
  id: string; property_address: string | null; full_name: string | null; owner_name_records: string | null
  mackie_notice_hold: string | null; herald_elapsed_sale_date: string | null
  dnc: unknown; dnc_status: unknown; owner_occupied: string | null; probate_hold: string | null
  mailing_address: string | null; lane_mailing: string | null; metro_mailing: string | null
  comptroller_mailing: string | null; padctn_mailing: string | null; tpad_mailing: string | null
}
// The same owner mailing sources the bots and the ranking view read, most
// direct first. property_lane.mailing is the bots' own best pick.
const STAGED_COLS = "id,property_address,full_name,owner_name_records,mackie_notice_hold,herald_elapsed_sale_date," +
  "dnc:phone_metadata->dnc,dnc_status:phone_metadata->dnc_status,owner_occupied:raw_payload->>owner_occupied," +
  "probate_hold:raw_payload->probate_review->>contact_hold,mailing_address:raw_payload->>mailing_address," +
  "lane_mailing:raw_payload->property_lane->>mailing,metro_mailing:raw_payload->metro_parcel->>owner_mailing," +
  "comptroller_mailing:raw_payload->comptroller_parcel->>owner_mailing,padctn_mailing:raw_payload->padctn->>mailing_address," +
  "tpad_mailing:raw_payload->tpad->>mailing_address"

const flagged = (v: unknown) => v === true || /^(true|dnc)$/i.test(String(v ?? "").trim())

export async function mailQueue(query: MailQuery, env: Record<string, string | undefined> = process.env): Promise<{ rows: MailRow[]; hasMore: boolean }> {
  if (!supabaseAdmin) throw new Error("Database not configured.")
  const page = Math.max(0, Math.min(query.page ?? 0, MAX_LEADS / MAIL_PAGE_SIZE - 1))
  const limit = (page + 1) * MAIL_PAGE_SIZE
  const listed = await listLeads("foreclosure", { county: query.county || undefined, q: query.q || undefined, limit })
  if (listed.error) throw new Error(listed.error)
  const leads = listed.rows.slice(page * MAIL_PAGE_SIZE, limit)
  if (!leads.length) return { rows: [], hasMore: false }
  // Every record of a house counts: an opt-out or a letter logged under one
  // of them holds for the household.
  const slugsOf = (l: (typeof leads)[number]) => [l.slug, ...(l.others ?? []).map((o) => o.slug)].filter((s): s is string => Boolean(s))
  const ids = leads.flatMap((l) => [l.staging_id, ...(l.others ?? []).map((o) => o.staging_id)])
  const slugs = [...new Set(leads.flatMap(slugsOf))]

  const [staged, live, optOuts, letters, closed] = await Promise.all([
    supabaseAdmin.from("homeowner_requests_staging").select(STAGED_COLS).in("id", ids),
    slugs.length ? supabaseAdmin.from("homeowner_requests").select("pipeline_lead_key,dnc:phone_metadata->dnc,dnc_status:phone_metadata->dnc_status")
      .eq("source", "bot").in("pipeline_lead_key", slugs).limit(200) : Promise.resolve({ data: [], error: null }),
    slugs.length ? supabaseAdmin.from("dialer_activities").select("listing_slug")
      .in("listing_slug", slugs).eq("outcome", "do_not_call").limit(200) : Promise.resolve({ data: [], error: null }),
    slugs.length ? supabaseAdmin.from("dialer_activities").select("listing_slug,notes,occurred_at")
      .in("listing_slug", slugs).like("notes", "Mail letter %").order("occurred_at").limit(300) : Promise.resolve({ data: [], error: null }),
    slugs.length ? supabaseAdmin.from("dialer_lead_workflow").select("listing_slug")
      .in("listing_slug", slugs).eq("status", "closed_lost").limit(200) : Promise.resolve({ data: [], error: null }),
  ])
  // A failed read must not look like "no opt-out on file".
  if (staged.error || live.error || optOuts.error || letters.error || closed.error) throw new Error("Unable to read lead holds.")
  // Every refusal the contact gate reads for the house: a flag, a logged request, a text to stop, a text opt-out.
  const refusedHouse = await houseOptOuts(slugs).catch(() => { throw new Error("Unable to read lead holds.") })

  const stagedOf = new Map((staged.data as unknown as Staged[]).map((s) => [s.id, s]))
  const noContact = new Set<string>()
  for (const r of (live.data ?? []) as { pipeline_lead_key: string; dnc: unknown; dnc_status: unknown }[]) {
    if (flagged(r.dnc) || flagged(r.dnc_status)) noContact.add(r.pipeline_lead_key)
  }
  for (const r of (optOuts.data ?? []) as { listing_slug: string }[]) noContact.add(r.listing_slug)
  const closedLost = new Set(((closed.data ?? []) as { listing_slug: string }[]).map((r) => r.listing_slug))
  const mailedOf = new Map<string, MailRow["mailed"]>()
  for (const r of (letters.data ?? []) as { listing_slug: string; notes: string; occurred_at: string }[]) {
    const template = mailedTemplate(r.notes)
    if (template) mailedOf.set(r.listing_slug, [...(mailedOf.get(r.listing_slug) ?? []), { template, at: r.occurred_at }])
  }

  const rows = leads.map((lead): MailRow => {
    const s = stagedOf.get(lead.staging_id)
    const mailed = slugsOf(lead).flatMap((slug) => mailedOf.get(slug) ?? [])
    const records = [s, ...(lead.others ?? []).map((o) => stagedOf.get(o.staging_id))]
    const ownerName = s?.owner_name_records ?? s?.full_name ?? lead.owner_name
    const propertyAddress = s?.property_address ?? lead.property_address
    const mailing: MailingCandidate[] = s ? [
      { source: "lead record", value: s.mailing_address },
      { source: "assessor record", value: s.lane_mailing },
      { source: "Metro parcel", value: s.metro_mailing },
      { source: "state parcel", value: s.comptroller_mailing },
      { source: "Davidson assessor", value: s.padctn_mailing },
      { source: "state assessment", value: s.tpad_mailing },
    ] : []
    const hold = !s ? "lead record could not be read."
      : !lead.slug ? "lead has no pipeline key, so a mailed letter could not be logged."
      : s.mackie_notice_hold ? "trustee notice under review."
      : s.herald_elapsed_sale_date ? "advertised sale date elapsed."
      : s.probate_hold === "true" ? "probate contact hold."
      : null
    const result = buildLetter(query.template, {
      preForeclosure: lead.fit_label.startsWith("Foreclosure"),
      ownerName, propertyAddress, mailing,
      ownerOccupied: s?.owner_occupied === "true",
      saleDate: lead.sale_date,
      doNotContact: records.some((r) => flagged(r?.dnc) || flagged(r?.dnc_status)) || slugsOf(lead).some((slug) => noContact.has(slug) || refusedHouse.has(slug)),
      closedLost: lead.status === "closed_lost" || slugsOf(lead).some((slug) => closedLost.has(slug)),
      hold,
      mailed: mailed.map((m) => m.template),
    }, env)
    return { id: lead.staging_id, slug: lead.slug, county: lead.county, ownerName, propertyAddress, saleDate: lead.sale_date, mailed, result }
  })
  return { rows, hasMore: leads.length === MAIL_PAGE_SIZE && limit < MAX_LEADS }
}
