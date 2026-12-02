import { publicSourceUrl } from "@/lib/colorado-research"
import { type PilotReview } from "@/lib/pilot-review"
import { PilotReviewCard } from "@/app/crm/pilot-review-card"
import { money } from "@/app/crm/ui"

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
const text = (value: unknown): string => typeof value === "string" ? value : ""
const amount = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? money(value) : "Not recorded"

export function ColoradoRecord({ raw, sourceUrl, review }: { raw: Record<string, unknown> | null; sourceUrl: string | null; review: PilotReview | null }) {
  const url = publicSourceUrl(sourceUrl)
  const originalSale = typeof raw?.original_sale_date === "string" ? raw.original_sale_date.slice(0, 10) : null
  const ned = object(raw?.co_ned), assessor = object(raw?.co_assessor)
  const parcel = assessor.status === "matched" ? object(assessor.match) : {}
  const assessorUrl = publicSourceUrl(assessor.source_url), mailing = object(parcel.mailing_address)
  return <>
    <section className="crm-card"><h2>Published NED evidence</h2>
      <p>Research hold. The notice identifies a reported borrower and property, not verified current ownership or authority to sell. Current case and sale status are unknown.</p>
      <p>A reported loan balance is dated evidence, not a current payoff. Assessor values are tax valuations, not an appraisal or auction guarantee. Verify liens, costs and financial runway using the existing Tennessee review requirements.</p>
      <dl className="crm-props">
        <dt>Report-listed owner</dt><dd>{text(ned.current_owner) || "Not recorded"}</dd>
        <dt>Published address</dt><dd>{text(ned.address) || "Not recorded"}</dd>
        <dt>Original note amount</dt><dd>{amount(ned.original_note_amount)} · historical loan amount</dd>
        <dt>Reported current amount</dt><dd>{amount(ned.reported_current_amount)} · as of {text(ned.amount_as_of) || "unknown date"}; not a payoff</dd>
      </dl>
      {originalSale && <p>Original advertised sale: {originalSale}. This date does not establish a current scheduled sale or completed sale.</p>}
      {url && <a href={url} target="_blank" rel="noopener noreferrer">Read the published county report</a>}
    </section>
    <section className="crm-card"><h2>Independent county assessment</h2>
      <p>{assessor.status === "matched" ? "Exact address match. Current title and signer authority still require review." : "No independently matched assessment available. Keep the valuation and ownership gap open."}</p>
      {assessor.status === "matched" && <dl className="crm-props">
        <dt>Parcel</dt><dd>{text(parcel.parcel_id) || "Not recorded"}</dd>
        <dt>Assessment-listed owner</dt><dd>{Array.isArray(parcel.owner_of_record) ? parcel.owner_of_record.map(text).filter(Boolean).join(" / ") || "Not recorded" : "Not recorded"}</dd>
        <dt>Mailing address</dt><dd>{[mailing.street, mailing.city, mailing.state, mailing.zip].map(text).filter(Boolean).join(", ") || "Not recorded"}</dd>
        <dt>County actual value</dt><dd>{amount(parcel.assessor_actual_value)}</dd>
        <dt>Tax assessed value</dt><dd>{amount(parcel.tax_assessed_value)}</dd>
        <dt>Value vintage</dt><dd>{text(parcel.value_vintage) || "Unknown"}</dd>
        <dt>Retrieved</dt><dd>{text(assessor.checked_on) || "Not recorded"}</dd>
      </dl>}
      {text(assessor.attribution) && <p className="crm-faint">{text(assessor.attribution)}</p>}
      {assessorUrl && <a href={assessorUrl} target="_blank" rel="noopener noreferrer">County assessment source</a>}
    </section>
    {review ? <PilotReviewCard review={review} /> : <p className="crm-empty">The review card is missing or invalid. Keep this record on research hold.</p>}
  </>
}
