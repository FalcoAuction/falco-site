"use client"

import { useState } from "react"
import StepForm, { postJson, type StepValues } from "../../v2/step-form"
import { AnswersCue, PageHead, PageSec, SitePage } from "../../v2/site-page"
import { TN_COUNTIES, UNAVAILABLE, type Answer } from "@/lib/house-lookup"

const FAIL = "Something went wrong. Try again or email help@falco.llc."
const s = (v: StepValues, k: string) => (typeof v[k] === "string" ? (v[k] as string).trim() : "")

/** The foreclosure sale check: the hook, the one-line form and its answer,
 *  then the explanations. The address stays in this page's state. It is sent
 *  in the request body, never in a URL, and only reaches a homeowner request
 *  if the visitor fills that in and sends it. */
export default function CheckForm() {
  const [address, setAddress] = useState("")
  const [county, setCounty] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Answer | null>(null)
  // A changed address has no answer yet, so the old one comes down.
  const edit = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setResult(null); setError(null) }

  async function check(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setResult(null)
    setPending(true)
    try {
      const res = await fetch("/api/foreclosure/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address, county }) })
      const json = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Partial<Answer>) | null
      if (!res.ok || json?.ok !== true || typeof json.message !== "string") setError(json?.error ?? UNAVAILABLE)
      else setResult({ found: json.found === true, saleDate: json.saleDate ?? null, county: json.county ?? null, source: json.source ?? null, message: json.message })
    } catch {
      setError(UNAVAILABLE)
    } finally {
      setPending(false)
    }
  }

  return (
    <SitePage>
      <PageHead
        label="Foreclosure sale check"
        title="Is your house on a foreclosure sale list?"
        lede="Type the address. We check it against foreclosure sale notices published in Tennessee newspapers and on trustee sale lists. Checking costs nothing, we do not save the address, and nobody will contact you. If you ask us for help, there is no FALCO fee or seller commission."
      />

      <PageSec id="check" label="Check an address" title="One address, one answer.">
        <div className="pg-form r">
          <form onSubmit={check}>
            <div className="st-field">
              <label className="pg-label" htmlFor="check-address">Street address, with city or ZIP</label>
              <input id="check-address" className="st-in" type="text" required maxLength={160} autoComplete="street-address" placeholder="123 Main St, Nashville 37206"
                value={address} onChange={edit(setAddress)} />
            </div>
            <div className="st-field">
              <label className="pg-label" htmlFor="check-county">County</label>
              <select id="check-county" className="st-in" required value={county} onChange={edit(setCounty)}>
                <option value="">Pick the county</option>
                {TN_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            {error && <div className="warn" role="alert">{error}</div>}
            <div className="st-go">
              <button type="submit" className="pill dark" disabled={pending}>
                {pending ? "Checking..." : "Check this address"} <sub>→</sub>
              </button>
            </div>
          </form>
          <div role="status" aria-live="polite">
            {result && (
              <>
                <h3 className="d3" style={{ marginTop: 28 }}>{result.found ? "A sale notice was published." : "No notice found in the lists we read."}</h3>
                <p className="lede">{result.message}</p>
                <p className="xs">This is not legal advice. Your notice and your lender are the authority.</p>
              </>
            )}
          </div>
        </div>
        <AnswersCue />
      </PageSec>

      {result && (
        <PageSec id="help" label="Want help?" title="Ask us to look at your options." note="No FALCO fee or seller commission. Payoffs, liens and closing costs may still apply.">
          <div className="pg-form r">
            <StepForm
              key={`${address}|${county}`}
              submitLabel="Ask for help"
              initial={{ propertyAddress: address.trim(), county, ...(result.saleDate ? { trusteeSaleDate: result.saleDate } : {}) }}
              steps={[
                {
                  kind: "fields",
                  q: "The numbers you know.",
                  sub: `For ${address.trim()}. Leave anything you're not sure of blank.`,
                  fields: [
                    { name: "trusteeSaleDate", label: "Sale date, if there is one", type: "date" },
                    { name: "mortgageBalance", label: "Roughly what's owed", format: "amount", inputMode: "numeric", placeholder: "e.g. 285000" },
                  ],
                },
                {
                  kind: "fields",
                  q: "Anything we should know?",
                  sub: "Other liens, who lives there, what you've tried. Optional.",
                  fields: [{ name: "situationNotes", label: "Anything we should know", type: "textarea" }],
                },
                {
                  kind: "fields",
                  q: "How do we reach you?",
                  sub: "Leave an email or callback number. We aim to respond within one business day.",
                  fields: [
                    { name: "fullName", label: "Your name", required: true, autoComplete: "name" },
                    { name: "email", label: "Email", type: "email", autoComplete: "email" },
                    { name: "phone", label: "Phone", type: "tel", autoComplete: "tel", placeholder: "(___) ___-____" },
                    { name: "bestCallback", label: "Best time to call", placeholder: "e.g. weekdays after 6pm" },
                  ],
                },
              ]}
              smsOptIn={{ name: "fullName", phone: "phone", property: "propertyAddress" }}
              onSubmit={(v) => {
                if (!s(v, "email") && s(v, "phone").replace(/\D/g, "").length < 10) return Promise.resolve("Add an email or a valid callback number.")
                return postJson(
                  "/api/homeowners/request",
                  {
                    fullName: s(v, "fullName"),
                    email: s(v, "email"),
                    phone: s(v, "phone"),
                    propertyAddress: s(v, "propertyAddress"),
                    county: s(v, "county"),
                    trusteeSaleDate: s(v, "trusteeSaleDate") || null,
                    mortgageBalance: s(v, "mortgageBalance") || null,
                    bestCallback: s(v, "bestCallback"),
                    situationNotes: s(v, "situationNotes"),
                    referrer: "",
                  },
                  FAIL
                )
              }}
              done={{
                title: "Thank you. We've got it.",
                text: "We aim to respond within one business day to review your details and explain the next step. Questions: help@falco.llc.",
              }}
            />
          </div>
        </PageSec>
      )}

      <PageSec id="answers" label="What this is" title="What the check does and does not do.">
        <ul className="rows r">
          <li>
            <b>It reads public notices.</b>
            <span> Before a foreclosure sale in Tennessee, a notice is published. We read newspaper legal notices and the sale lists some trustees post. We do not read every one.</span>
          </li>
          <li>
            <b>Not found does not mean no sale.</b>
            <span> We can miss a notice, and we hold back any date we are not sure of. Your lender&apos;s notice is what counts.</span>
          </li>
          <li>
            <b>It shows very little.</b>
            <span> Only whether a notice naming the address was published, the sale date it gives, the county and the kind of list. No names, no amounts. The notice itself is public record and says more than this page does.</span>
          </li>
          <li>
            <b>Sale dates change.</b>
            <span> A sale can be postponed or called off after the notice runs. Confirm the date with the trustee or your lender.</span>
          </li>
          <li>
            <b>Checking is private.</b>
            <span> We do not save the address you check, and checking does not put you on a list. You only hear from us if you ask.</span>
          </li>
          <li>
            <b>This is not legal advice.</b>
            <span> Your notice and your lender are the authority. For legal questions, talk to a Tennessee attorney or a HUD-approved housing counselor.</span>
          </li>
        </ul>
      </PageSec>

      <PageSec label="If there is a sale date" title="You may still have time to sell it yourself.">
        <ul className="rows r">
          <li>
            <b>Selling before the sale is still your choice.</b>
            <span> Until the trustee sale happens, the house is yours to sell. A sale you run can pay off the loan, and what is left can go to you. It depends on the house, what is owed and how much time is left.</span>
          </li>
          <li>
            <b>FALCO helps owners sell by auction before the trustee sale.</b>
            <span> No FALCO fee or seller commission. Payoffs, liens and closing costs may still apply.</span>
          </li>
        </ul>
      </PageSec>
    </SitePage>
  )
}
