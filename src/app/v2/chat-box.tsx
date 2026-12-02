"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"

type Turn = { role: "user" | "assistant"; content: string; typed?: boolean }

/** Replies are shown immediately, without decorative typing animation. */
function Typed({ text }: { text: string; onStep: () => void }) {
  return <span>{text}</span>
}

/** Example requests rolling up through the empty input, one line at a
 *  time, on an endless loop: the list ends with a copy of the first line,
 *  and on reaching it the track jumps back to the top with no slide. */
function Marquee({ items }: { items: string[] }) {
  const [i, setI] = useState(0)
  const [snap, setSnap] = useState(false)
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    let interval: number | undefined
    const sync = () => {
      window.clearInterval(interval)
      if (motion.matches) setI(0)
      else interval = window.setInterval(() => setI((c) => c + 1), 2600)
    }
    if (!motion.matches) interval = window.setInterval(() => setI((c) => c + 1), 2600)
    motion.addEventListener("change", sync)
    return () => {
      window.clearInterval(interval)
      motion.removeEventListener("change", sync)
    }
  }, [])
  useEffect(() => {
    if (i < items.length) return
    const id = window.setTimeout(() => {
      setSnap(true)
      setI(0)
    }, 700)
    return () => window.clearTimeout(id)
  }, [i, items.length])
  useEffect(() => {
    if (!snap) return
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setSnap(false))
    })
    return () => cancelAnimationFrame(id)
  }, [snap])
  return (
    <span className="cb-marquee" aria-hidden="true">
      <span className={snap ? "cb-mq-track snap" : "cb-mq-track"} style={{ transform: `translateY(${-i * 1.5}em)` }}>
        {[...items, items[0]].map((text, index) => <span key={index}>{text}</span>)}
      </span>
    </span>
  )
}

const GREETING = "What do you need sold, or what are you looking for?"
const STARTERS = [
  "Settling an estate",
  "A house with a sale date",
  "Closing a business",
  "Vehicles or equipment",
  "I'm an agent with a listing to sell",
  "I'm looking to buy",
]
const MAX_CHARS = 1000

type Props = {
  mode?: "intake" | "faq"
  greeting?: string
  starters?: string[]
  placeholder?: string
  inputId?: string
  /** Hide the opening question until a conversation starts; the input's
   *  placeholder already asks it. */
  quiet?: boolean
  compact?: boolean
  note?: string
  /** Example requests typed into the empty input's placeholder in turn. */
  examples?: string[]
}

/** Homepage assistant. Sends the running conversation to /api/chat. */
export default function ChatBox({
  mode = "intake",
  greeting = GREETING,
  starters = STARTERS,
  placeholder = "Tell us what has to sell, or what you want to buy",
  inputId = "cbInput",
  quiet = false,
  compact = false,
  examples,
  note = "AI assistant. Not legal or financial advice. Licensed Tennessee firms run every sale.",
}: Props) {
  const [turns, setTurns] = useState<Turn[]>([
    { role: "assistant", content: greeting },
  ])
  const [draft, setDraft] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [leadSaved, setLeadSaved] = useState(false)
  const logRef = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(false)

  // Scroll the log itself, never the page around it.
  const toBottom = useCallback(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])
  useEffect(toBottom, [turns, pending, toBottom])

  async function send(raw: string) {
    const text = raw.trim()
    if (!text || pending) return
    const next: Turn[] = [...turns, { role: "user", content: text }]
    setDraft("")
    setError(null)
    setPending(true)
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, leadSaved, mode }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.reply) {
        setDraft(text)
        setError(body?.error ?? "That didn't go through. Try again or email help@falco.llc.")
        return
      }
      setTurns([...next, { role: "assistant", content: body.reply, typed: true }])
      if (body.leadSaved) setLeadSaved(true)
    } catch {
      setDraft(text)
      setError("That didn't go through. Try again or email help@falco.llc.")
    } finally {
      setPending(false)
    }
  }

  const started = turns.length > 1
  // Roll examples through the empty input until someone taps in or starts.
  const rolling = !!examples?.length && !started && !focused && !pending && draft.length === 0

  return (
    <div className={`cb-chat${compact ? " cb-compact" : ""}`}>
      {(started || !quiet) && (
      <div className="cb-log" ref={logRef} role="log" aria-live="polite">
        {turns.map((t, i) => (
          <p
            key={i}
            className={t.role === "user" ? "cb-msg me" : i === 0 ? "cb-msg first" : "cb-msg"}
          >
            {t.typed ? <Typed text={t.content} onStep={toBottom} /> : t.content}
          </p>
        ))}
        {pending && (
          <p className="cb-msg dim cb-dots" aria-label="Thinking">
            <i /><i /><i />
          </p>
        )}
      </div>
      )}
      {!started && starters.length > 0 && (
        <div className="cb-starters">
          {starters.map((s, i) => (
            <button
              key={s}
              type="button"
              className="chip"
              style={{ "--i": i } as React.CSSProperties}
              onClick={() => send(s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      {error && <p className="cb-err" role="alert">{error} <Link href="/start">Send a request</Link> or <a href="mailto:help@falco.llc">email FALCO</a>.</p>}
      <form
        className="cb-input"
        aria-busy={pending}
        onSubmit={(e) => {
          e.preventDefault()
          send(draft)
        }}
      >
        <label className="skip" htmlFor={inputId}>
          Your message
        </label>
        <span className="cb-field">
          <input
            id={inputId}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={MAX_CHARS}
            placeholder={rolling ? "" : placeholder}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            autoComplete="off"
          />
          {rolling && examples ? <Marquee items={examples} /> : null}
        </span>
        <button className="pill dark" type="submit" disabled={pending || !draft.trim()}>
          {pending ? "Sending…" : <>Send <sub>→</sub></>}
        </button>
      </form>
      {compact ? (
        <details className="cb-disclosure">
          <summary>AI assistant</summary>
          <p className="xs">Not legal or financial advice. Messages are processed by OpenAI. Keep sensitive documents and account numbers out of chat. <Link href="/privacy">Privacy policy</Link>.</p>
        </details>
      ) : <p className="xs cb-note">{note} Messages are processed by OpenAI. <Link href="/privacy">How we use chat data</Link>. Keep sensitive documents and account numbers out of chat.</p>}
    </div>
  )
}
