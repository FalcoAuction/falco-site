"use client"

import Link from "next/link"
import { useRef, useState } from "react"
import { SMS_CONSENT_TEXT, recordSmsConsent } from "@/lib/sms-consent"

/**
 * One question per screen with a progress bar, the same flow as /start.
 * Every public form on the site is built from this so they all feel the
 * same: tap an answer and it moves on, optional screens say Skip, and the
 * last screen sends.
 */

export type StepField = {
  name: string
  label: string
  type?: "text" | "email" | "tel" | "date" | "textarea"
  placeholder?: string
  required?: boolean
  hint?: string
  autoComplete?: string
  inputMode?: "numeric" | "tel" | "email" | "text"
}

export type Step =
  | { kind: "fields"; q: string; sub?: string; fields: StepField[] }
  | { kind: "choice"; q: string; sub?: string; name: string; options: string[]; multi?: boolean }
  | { kind: "check"; q: string; sub?: string; name: string; text: string }

export type StepValues = Record<string, string | string[] | boolean>

const isoToText = (v: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(5, 7)}/${v.slice(8, 10)}/${v.slice(0, 4)}` : ""

/**
 * A date you can type (MM/DD/YYYY, slashes added as you go) or pick. On a
 * phone a plain date input throws up the full calendar the moment it gets
 * focus, covering the question. Here the box is ordinary text and the
 * calendar only opens from its button: a native date input laid invisibly
 * over the button, so the tap reaches it directly on every phone. The
 * stored value stays YYYY-MM-DD, the same as the date input sent before.
 */
function DateField({
  id,
  label,
  value,
  onChange,
  autoFocus,
}: {
  id: string
  label: string
  value: string
  onChange: (iso: string) => void
  autoFocus?: boolean
}) {
  const [text, setText] = useState(() => isoToText(value))
  const native = useRef<HTMLInputElement>(null)
  const type = (raw: string) => {
    const d = raw.replace(/\D/g, "").slice(0, 8)
    setText(d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d)
    if (d.length < 8) return onChange("")
    const mm = +d.slice(0, 2)
    const dd = +d.slice(2, 4)
    const yy = +d.slice(4)
    const dt = new Date(yy, mm - 1, dd)
    const ok = dt.getFullYear() === yy && dt.getMonth() === mm - 1 && dt.getDate() === dd
    onChange(ok ? `${d.slice(4)}-${d.slice(0, 2)}-${d.slice(2, 4)}` : "")
  }
  return (
    <div className="st-date">
      <input
        id={id}
        className="st-in"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="MM/DD/YYYY"
        aria-label={label}
        value={text}
        onChange={(e) => type(e.target.value)}
        autoFocus={autoFocus}
      />
      <span className="st-cal" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
          <path d="M3.5 9.5h17M8 3.5v3M16 3.5v3" />
        </svg>
      </span>
      <input
        ref={native}
        className="st-cal-native"
        type="date"
        tabIndex={-1}
        aria-label={`Pick ${label.toLowerCase()} on a calendar`}
        value={value}
        onClick={() => {
          // Desktop Chrome only opens the picker from its icon; open it on any click.
          try {
            native.current?.showPicker()
          } catch {}
        }}
        onChange={(e) => {
          onChange(e.target.value)
          setText(isoToText(e.target.value))
        }}
      />
    </div>
  )
}

export default function StepForm({
  label,
  steps,
  initial = {},
  submitLabel = "Send",
  onSubmit,
  done,
  smsOptIn,
}: {
  label?: string
  steps: Step[]
  initial?: StepValues
  submitLabel?: string
  /** Returns an error message to show, or null when it went through. */
  onSubmit: (values: StepValues) => Promise<string | null>
  done: { title: string; text: string }
  /** Field names to use when the person ticks the optional SMS opt-in on
   *  the last screen. Unchecked by default and never required to submit. */
  smsOptIn?: { name: string; phone: string; property?: string }
}) {
  const [i, setI] = useState(0)
  const [values, setValues] = useState<StepValues>(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [finished, setFinished] = useState(false)
  const [optIn, setOptIn] = useState(false)
  const [optInNote, setOptInNote] = useState<string | null>(null)

  const n = steps.length
  const last = i === n - 1
  const step = steps[i]
  const str = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : "")
  const list = (k: string) => (Array.isArray(values[k]) ? (values[k] as string[]) : [])
  const set = (k: string, v: string | string[] | boolean) => setValues((cur) => ({ ...cur, [k]: v }))
  // Focus follows the person once they've moved through the form. On first
  // load nothing grabs focus, or the browser would scroll the page past the
  // headline down to wherever the form sits.
  const [moved, setMoved] = useState(false)
  // Phones keep the question in view: no auto-focus, so neither the
  // keyboard nor a picker jumps up over it. A mouse and keyboard still get
  // the cursor in the next box.
  const [finePointer] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches
  )
  const next = () => {
    setMoved(true)
    setI((x) => Math.min(x + 1, n - 1))
  }
  const back = () => {
    setMoved(true)
    setI((x) => Math.max(x - 1, 0))
  }

  async function advance(e?: React.FormEvent) {
    e?.preventDefault()
    if (!last) {
      next()
      return
    }
    setError(null)
    const phone = smsOptIn ? str(smsOptIn.phone).trim() : ""
    if (optIn && smsOptIn && phone.replace(/\D/g, "").length < 10) {
      setError("Add a mobile number to get texts, or uncheck the text box.")
      return
    }
    setPending(true)
    try {
      const err = await onSubmit(values)
      if (err) {
        setError(err)
        return
      }
      // The request went through; the opt-in is recorded separately and a
      // failure there never undoes it.
      if (optIn && smsOptIn) {
        const consentErr = await recordSmsConsent({
          name: str(smsOptIn.name).trim(),
          phone,
          property: smsOptIn.property ? str(smsOptIn.property).trim() : "",
        })
        setOptInNote(consentErr ? "Your text opt-in didn't save. We'll stick to email." : null)
      }
      setFinished(true)
    } catch {
      setError("Something went wrong. Try again or email help@falco.llc.")
    } finally {
      setPending(false)
    }
  }

  // The bar never starts empty, and only fills once it's sent.
  const progress = finished ? 100 : Math.round(((i + 1) / (n + 1)) * 100)
  const answered =
    step.kind === "fields"
      ? step.fields.some((f) => str(f.name).trim())
      : step.kind === "choice"
        ? step.multi
          ? list(step.name).length > 0
          : Boolean(str(step.name))
        : values[step.name] === true

  const required = step.kind === "fields" && step.fields.some((f) => f.required)
  const goLabel = last ? (pending ? "Sending..." : submitLabel) : answered || required ? "Next" : "Skip"

  return (
    <div className="stf">
      <div className="st-top">
        {label && <p className="st-label">{label}</p>}
        <div
          className="st-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <i style={{ width: `${progress}%` }} />
        </div>
        <div className="st-meta">
          {i > 0 && !finished ? (
            <button type="button" className="st-back" onClick={back}>
              ← Back
            </button>
          ) : (
            <span />
          )}
          <span>{finished ? "Done" : `${i + 1} of ${n}`}</span>
        </div>
      </div>

      <div className="st-step" key={finished ? "done" : i}>
        {finished ? (
          <>
            <h2 className="st-q">{done.title}</h2>
            <p className="st-sub">{done.text}</p>
            {optInNote && <p className="st-sub">{optInNote}</p>}
            <Link className="pill line" href="/">
              Back to home
            </Link>
          </>
        ) : (
          <form onSubmit={advance}>
            <h2 className="st-q">{step.q}</h2>
            {step.sub && <p className="st-sub">{step.sub}</p>}

            {step.kind === "fields" &&
              step.fields.map((f, k) => (
                <div key={f.name} className="st-field">
                  {step.fields.length > 1 && (
                    <label className="pg-label" htmlFor={`stf-${f.name}`}>
                      {f.label}
                      {f.required && <em>*</em>}
                    </label>
                  )}
                  {f.type === "date" ? (
                    <DateField
                      id={`stf-${f.name}`}
                      label={f.label}
                      value={str(f.name)}
                      onChange={(v) => set(f.name, v)}
                    />
                  ) : f.type === "textarea" ? (
                    <textarea
                      id={`stf-${f.name}`}
                      className="st-in"
                      rows={4}
                      required={f.required}
                      value={str(f.name)}
                      onChange={(e) => set(f.name, e.target.value)}
                      placeholder={f.placeholder}
                      aria-label={f.label}
                      autoFocus={moved && finePointer && k === 0}
                    />
                  ) : (
                    <input
                      id={`stf-${f.name}`}
                      className="st-in"
                      type={f.type ?? "text"}
                      required={f.required}
                      value={str(f.name)}
                      onChange={(e) => set(f.name, e.target.value)}
                      placeholder={f.placeholder}
                      aria-label={f.label}
                      autoComplete={f.autoComplete}
                      inputMode={f.inputMode}
                      autoFocus={moved && finePointer && k === 0}
                    />
                  )}
                  {f.hint && <p className="pg-hint">{f.hint}</p>}
                </div>
              ))}

            {step.kind === "choice" && (
              <div className={`st-opts${step.options.length > 5 ? " two" : ""}`}>
                {step.options.map((o) => {
                  const on = step.multi ? list(step.name).includes(o) : str(step.name) === o
                  return (
                    <button
                      key={o}
                      type="button"
                      className="st-opt"
                      aria-pressed={on}
                      onClick={() => {
                        if (step.multi) {
                          const cur = list(step.name)
                          set(step.name, on ? cur.filter((x) => x !== o) : [...cur, o])
                        } else {
                          set(step.name, o)
                          if (!last) next()
                        }
                      }}
                    >
                      {o}
                    </button>
                  )
                })}
              </div>
            )}

            {step.kind === "check" && (
              <label className="st-check">
                <input
                  type="checkbox"
                  required
                  checked={values[step.name] === true}
                  onChange={(e) => set(step.name, e.target.checked)}
                />
                <span>{step.text}</span>
              </label>
            )}

            {/* Optional SMS opt-in: unchecked, separate from submitting, and
                never a condition of anything (A2P 10DLC). */}
            {last && smsOptIn && (
              <label className="st-check st-optin">
                <input
                  type="checkbox"
                  checked={optIn}
                  onChange={(e) => setOptIn(e.target.checked)}
                />
                <span>
                  {SMS_CONSENT_TEXT.replace(" Privacy policy: falco.llc/privacy.", "")}{" "}
                  <Link href="/privacy">Privacy policy</Link>. Optional.
                </span>
              </label>
            )}

            {error && <div className="warn">{error}</div>}

            {/* A single-choice screen moves on by itself, so it only needs a
                button when it can be skipped or is the last screen. */}
            {(step.kind !== "choice" || step.multi || last || !answered) && (
              <div className="st-go">
                <button
                  type="submit"
                  className="pill dark"
                  disabled={pending || (step.kind === "check" && values[step.name] !== true)}
                >
                  {goLabel} <sub>→</sub>
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  )
}

/** Reads a JSON API response and returns its error text, or null on success. */
export async function postJson(url: string, body: unknown, fallbackError: string): Promise<string | null> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null
  if (!res.ok || json?.ok === false) return json?.error ?? fallbackError
  return null
}
