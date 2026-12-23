"use client"

import { useState } from "react"
import { ALWAYS, type CallScript, type TextScript } from "@/lib/jp-scripts"
import { TextLink } from "./text-link"

export function CopyButton({ text, label = "Copy", quiet = false }: { text: string; label?: string; quiet?: boolean }) {
  const [state, setState] = useState<"" | "ok" | "err">("")
  async function copy() {
    let ok = await navigator.clipboard?.writeText(text).then(() => true, () => false)
    if (!ok) { // Some browsers block the clipboard API; the old way still works there.
      const box = Object.assign(document.createElement("textarea"), { value: text, readOnly: true })
      box.style.cssText = "position:fixed;top:0;opacity:0"
      document.body.append(box); box.select()
      ok = document.execCommand("copy"); box.remove()
    }
    setState(ok ? "ok" : "err")
    if (ok) setTimeout(() => setState(""), 1800)
  }
  return <button type="button" className={quiet ? "crm-btn" : "crm-btn primary"} onClick={copy} aria-live="polite">{state === "ok" ? "Copied" : state === "err" ? "Select the text and copy it" : label}</button>
}

export type SendTo = { number: string; digits: string; label: string; office: boolean; texts: TextScript[] }

/** `sendTo`: the numbers a text can go to. Without it (the Scripts page) texts can only be copied. */
export function ScriptView({ call, texts, letter, textsHeld, sendTo, leadId }: { call: CallScript; texts: TextScript[]; letter?: string | null; textsHeld?: string | null; sendTo?: SendTo[]; leadId?: string }) {
  const [pick, setPick] = useState(0)
  const to = sendTo?.[pick] ?? sendTo?.[0]
  const [tab, setTab] = useState<"call" | "text" | "letter">("call")
  const tabs = [["call", "Call script"], ["text", "Text scripts"], ...(letter ? [["letter", "Letter"]] : [])] as ["call" | "text" | "letter", string][]
  return (
    <section className="crm-card">
      <div className="crm-card-head">
        <div className="crm-seg" role="group" aria-label="Script type">
          {tabs.map(([k, label]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>)}
        </div>
      </div>
      {tab === "call" ? (
        <div className="crm-card-body jp-script">
          <div className="jp-goal"><span>Goal</span>{call.goal}</div>
          <div className="jp-script-cols">
            <ol className="jp-steps">
              {call.steps.map((s) => <li key={s.label}><div className="jp-step-label">{s.label}</div><div className="jp-say">{s.say}</div></li>)}
            </ol>
            <div className="jp-hit">
              <h3>Points to hit</h3>
              <ul>{call.hit.map((h) => <li key={h}><label><input type="checkbox" /><span>{h}</span></label></li>)}</ul>
              <h3>Every call</h3>
              <ul className="jp-rules">{ALWAYS.map((a) => <li key={a}>{a}</li>)}</ul>
            </div>
          </div>
          <h3 className="jp-h3">If they say</h3>
          <dl className="jp-push">{call.pushback.map((p) => <div key={p.they}><dt>{p.they}</dt><dd>{p.say}</dd></div>)}</dl>
          <h3 className="jp-h3">Voicemail</h3>
          <div className="jp-say quiet">{call.voicemail}</div>
        </div>
      ) : tab === "letter" && letter ? (
        <div className="crm-card-body jp-texts"><article className="jp-text"><div className="jp-text-body">{letter}</div><div className="jp-text-foot"><span className="crm-muted">Safest first touch for a homeowner</span><CopyButton text={letter} label="Copy letter" /></div></article></div>
      ) : (
        <div className="crm-card-body jp-texts">
          {textsHeld ? <div className="crm-note">{textsHeld}</div> : null}
          {!textsHeld && to && sendTo ? (
            <div className="jp-sendto">
              {sendTo.length > 1 ? <label>Text to <select className="crm-select" value={sendTo.indexOf(to)} onChange={(e) => setPick(Number(e.target.value))}>{sendTo.map((s, i) => <option key={s.digits} value={i}>{s.number}, {s.label}</option>)}</select></label>
                : <span>Texts go to <b>{to.number}</b>, {to.label}</span>}
              {to.office ? <span className="crm-muted">Office lines may not take texts.</span> : null}
            </div>
          ) : !textsHeld && sendTo ? <div className="crm-note">No number here can get a text. Copy it if they give you a cell.</div> : null}
          {(to?.texts ?? texts).map((t) => (
            <article key={t.title} className="jp-text">
              <div className="jp-text-head"><b>{t.title}</b><span className="crm-muted">{t.when}</span></div>
              <div className="jp-text-body">{t.body}</div>
              {textsHeld ? null : <div className="jp-text-foot">
                <CopyButton text={t.body} quiet={!!to} />
                {to && leadId ? <TextLink key={to.digits} leadId={leadId} digits={to.digits} text={t} className="crm-btn primary jp-send">Text it</TextLink> : null}
              </div>}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
