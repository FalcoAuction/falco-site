import { money } from "@/app/crm/ui"

const obj = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
const text = (value: unknown) => typeof value === "string" ? value : ""

export function FloridaParcelCandidates({ raw }: { raw: unknown }) {
  const payload = obj(raw)
  const historicalTax = payload.source === "miami_dade_2026_tax_notice" && payload.historical_notice === true
  const publishedMatch = payload.fl_public_report === true && payload.parcel_candidate_basis === "published_parcel_or_address"
  const parcels = historicalTax ? (payload.fl_parcel ? [obj(payload.fl_parcel)] : []) : Array.isArray(payload.parcel_candidates) ? payload.parcel_candidates.map(obj) : []
  const rolls = Array.isArray(payload.parcel_roll_sources) ? payload.parcel_roll_sources.map(obj) : []
  return <section className="crm-card">
    <div className="crm-card-head"><h2>{historicalTax ? "Advertised tax parcel" : publishedMatch ? "Published property and assessment roll" : "Possible owner parcels"}</h2></div>
    <div className="crm-card-body">
      <p>{historicalTax ? "The advertised folio matches the assessment roll. The May 2026 notice does not establish that taxes remain unpaid today." : publishedMatch ? "The clerk's published parcel or address matches this assessment record. Current title, sale status and authority to sell remain unverified." : "These are name matches in the Florida assessment roll. Named court parties may not own the subject property. The court filing has not been tied to these candidates."}</p>
      {!parcels.length && <p>No parcel candidate found in the cached roll.</p>}
      {parcels.map((p, i) => <div key={`${text(p.parcel_id)}-${i}`}>
        <h3>{text(p.situs) || "Situs unavailable"}</h3>
        <dl className="crm-props">
          <dt>Parcel</dt><dd>{text(p.parcel_id)}</dd>
          <dt>Owner on roll</dt><dd>{text(p.owner)}</dd>
          <dt>Owner mailing</dt><dd>{text(p.mailing_address)}</dd>
          <dt>DOR just value</dt><dd>{typeof p.just_value === "number" ? money(p.just_value) : "Unknown"} · Assessment value, not a payoff or sale price</dd>
          <dt>Use code</dt><dd>{text(p.use_code)}</dd>
        </dl>
      </div>)}
      <p className="crm-muted">{rolls.map(r => `${text(r.name)}; source modified ${text(r.modified).slice(0, 10)}`).join(" · ")}</p>
      <a href="https://floridarevenue.com/property/Pages/DataPortal_RequestAssessmentRollGISData.aspx" target="_blank" rel="noopener noreferrer">Florida DOR assessment-roll source</a>
    </div>
  </section>
}
