"use client"

import { useState } from "react"
import { ALWAYS, type CallScript, type TextScript } from "@/lib/jp-scripts"

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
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
  return <button type="button" className="crm-btn primary" onClick={copy} aria-live="polite">{state === "ok" ? "Copied" : state === "err" ? "Select the text and copy it" : label}</button>
}

export function ScriptView({ call, texts, letter, textsHeld, smsTo }: { call: CallScript; texts: TextScript[]; letter?: string | null; textsHeld?: string | null; smsTo?: string | null }) {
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
          {texts.map((t) => (
            <article key={t.title} className="jp-text">
              <div className="jp-text-head"><b>{t.title}</b><span className="crm-muted">{t.when}</span></div>
              <div className="jp-text-body">{t.body}</div>
              {textsHeld ? null : <div className="jp-text-foot">
                {smsTo ? <a className="crm-btn" href={`sms:+1${smsTo}?&body=${encodeURIComponent(t.body)}`}>Open in Messages</a> : null}
                <CopyButton text={t.body} />
              </div>}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
