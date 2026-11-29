// Recorded calls on a lead: what happened, what the AI logged, and the
// transcript and recording (streamed through the authenticated proxy).

import { OUTCOME_LABELS, NEXT_ACTION_LABELS } from "@/lib/dialer-types"
import { CALL_STATE_LABELS, describeCall, type CallRow } from "@/lib/crm-calls"
import { CallEntryActions } from "./call-actions"
import { DraftActions } from "@/app/crm/draft-actions"

const STATE = CALL_STATE_LABELS
const WANTS: Record<string, string> = { yes: "Yes", no: "No", undecided: "Undecided", not_discussed: "Not discussed" }
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

export function CallLog({ calls, drafts = {} }: { calls: CallRow[]; drafts?: Record<number, { status: string; body: string }> }) {
  if (!calls.length) return null
  return (
    <section>
      <div className="crm-section-label">Calls</div>
      {calls.map((c) => {
        const r = c.ai_result
        return (
          <div key={c.id} className="crm-card" style={{ marginBottom: 10 }}>
            <div className="crm-card-head">
              <h2 style={{ fontSize: 14 }}>{describeCall(c)}</h2>
              <span className="spacer" />
              <span className={`pill ${c.ai_status === "needs_review" ? "amber" : c.ai_status === "applied" ? "green" : ""}`}>{STATE[c.ai_status] ?? c.ai_status}</span>
              <span className="crm-faint">{when(c.created_at)} CT</span>
            </div>
            <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {c.log_note ? <div className="crm-muted">{c.log_note}</div> : null}
              {c.ai_status === "needs_review" && c.ai_error ? <div className="crm-faint">Why: {c.ai_error}</div> : null}
              {r ? <>
                <div>{r.summary}</div>
                <dl className="crm-props">
                  <dt>Outcome</dt><dd>{OUTCOME_LABELS[r.outcome] ?? r.outcome}</dd>
                  <dt>Reached</dt><dd>{r.reached.replace(/_/g, " ")}</dd>
                  <dt>Wants to sell</dt><dd>{WANTS[r.wants_to_sell] ?? r.wants_to_sell}</dd>
                  {r.other_signers.length ? <><dt>Others who must sign</dt><dd>{r.other_signers.join(", ")}</dd></> : null}
                  {r.owner_stated_debt ? <><dt>Debt the owner stated</dt><dd>&ldquo;{r.owner_stated_debt}&rdquo; <span className="crm-faint">Owner&apos;s statement, not a verified payoff.</span></dd></> : null}
                  {r.objections.length ? <><dt>Objections</dt><dd>{r.objections.join("; ")}</dd></> : null}
                  {r.callback.date ? <><dt>Callback agreed</dt><dd>{r.callback.date}{r.callback.time ? ` ${r.callback.time} CT` : " (no time agreed)"}{r.callback.said ? <span className="crm-faint"> &ldquo;{r.callback.said}&rdquo;</span> : null}</dd></> : null}
                  <dt>Suggested next</dt><dd>{r.suggested_next_step || NEXT_ACTION_LABELS[r.next_action]}</dd>
                  {r.do_not_contact ? <><dt>Do not contact</dt><dd>Owner asked not to be contacted. Flag set; no follow-up drafted.</dd></> : null}
                </dl>
              </> : null}
              {c.sms_draft_id ? <FollowUpText id={c.sms_draft_id} draft={drafts[c.sms_draft_id]} /> : null}
              {c.email_draft ? (
                <details>
                  <summary className="crm-faint">Follow-up email draft (not sent)</summary>
                  <div style={{ whiteSpace: "pre-wrap", marginTop: 6 }}><strong>{c.email_draft.subject}</strong>{"\n\n"}{c.email_draft.body}</div>
                  <a className="crm-btn" style={{ marginTop: 6 }} href={`mailto:${c.email_draft.to}?subject=${encodeURIComponent(c.email_draft.subject)}&body=${encodeURIComponent(c.email_draft.body)}`}>Open in mail to review and send</a>
                </details>
              ) : null}
              {c.transcript ? <details><summary className="crm-faint">Transcript</summary><div style={{ whiteSpace: "pre-wrap", marginTop: 6, color: "var(--ink-2)" }}>{c.transcript}</div></details> : null}
              {c.recording_sid && !c.recording_deleted_at ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <audio controls preload="none" src={`/api/crm/calls/${c.id}/recording`} style={{ height: 32 }} />
                  <a className="crm-faint" href={`/api/crm/calls/${c.id}/recording`} target="_blank" rel="noreferrer">Play recording</a>
                </div>
              ) : c.recording_deleted_at ? <div className="crm-faint">Recording deleted after the retention period. Transcript kept.</div> : null}
              {c.ai_status === "applied" && c.activity_id && !c.undone_at ? (
                <CallEntryActions callId={c.id} summary={r?.summary ?? ""} nextAction={c.applied_workflow?.nextAction ?? null}
                  nextActionAt={c.applied_workflow?.nextActionAt ?? null} canUndo={!!c.prior_workflow && !!c.applied_workflow} />
              ) : null}
            </div>
          </div>
        )
      })}
    </section>
  )
}

/** The AI's follow-up text for a call: the review actions while it waits,
 *  else what became of it. */
function FollowUpText({ id, draft }: { id: number; draft?: { status: string; body: string } }) {
  if (!draft) return <div className="crm-faint">Follow-up text drafted (not sent).</div>
  if (draft.status === "pending_approval") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="crm-faint">Follow-up text waiting for your approval (not sent).</div>
        <DraftActions id={id} body={draft.body} />
      </div>
    )
  }
  const sent = draft.status === "manually_sent" || draft.status === "sent" || draft.status === "auto_sent"
  return (
    <details>
      <summary className="crm-faint">{sent ? "Follow-up text sent" : "Follow-up text discarded (not sent)"}</summary>
      <div style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{draft.body}</div>
    </details>
  )
}
