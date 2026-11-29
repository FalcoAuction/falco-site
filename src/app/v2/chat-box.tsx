"use client"

import { useCallback, useEffect, useRef, useState } from "react"

type Turn = { role: "user" | "assistant"; content: string; typed?: boolean }

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

/** Reveals a reply a few characters per frame, the way a person types it.
 *  Screen readers get the whole reply at once through aria-label. */
function Typed({ text, onStep }: { text: string; onStep: () => void }) {
  const [n, setN] = useState(() => (reducedMotion() ? text.length : 0))
  useEffect(() => {
    if (n >= text.length) return
    const per = Math.max(1, Math.round(text.length / 90))
    const id = window.setTimeout(() => {
      setN((c) => Math.min(text.length, c + per))
      onStep()
    }, 16)
    return () => window.clearTimeout(id)
  }, [n, text, onStep])
  return (
    <span aria-label={text}>
      <span aria-hidden="true">{text.slice(0, n)}</span>
    </span>
  )
}

/** Types example requests into an empty input's placeholder, one after
 *  another, so a visitor sees what they can ask before typing. */
function useCyclingPlaceholder(examples: string[] | undefined, fallback: string, paused: boolean) {
  const [ph, setPh] = useState(fallback)
  const active = !!examples?.length && !paused
  useEffect(() => {
    if (!active || !examples || reducedMotion()) return
    let i = 0
    let c = 0
    let erasing = false
    let id = 0
    const step = () => {
      const word = examples[i % examples.length]
      if (!erasing) {
        c += 1
        setPh(word.slice(0, c))
        if (c >= word.length) {
          erasing = true
          id = window.setTimeout(step, 1900)
          return
        }
        id = window.setTimeout(step, 55)
      } else {
        c -= 2
        setPh(word.slice(0, Math.max(0, c)))
        if (c <= 0) {
          erasing = false
          c = 0
          i += 1
          id = window.setTimeout(step, 350)
          return
        }
        id = window.setTimeout(step, 22)
      }
    }
    id = window.setTimeout(step, 1400)
    return () => window.clearTimeout(id)
  }, [active, examples])
  // Paused (typing, focused, mid-conversation) shows the plain placeholder.
  return active && ph ? ph : fallback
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
    setTurns(next)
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
        setError(body?.error ?? "That didn't go through. Try again or email help@falco.llc.")
        return
      }
      setTurns((cur) => [...cur, { role: "assistant", content: body.reply, typed: true }])
      if (body.leadSaved) setLeadSaved(true)
    } catch {
      setError("That didn't go through. Try again or email help@falco.llc.")
    } finally {
      setPending(false)
    }
  }

  const started = turns.length > 1
  const ph = useCyclingPlaceholder(examples, placeholder, started || focused || draft.length > 0)

  return (
    <div className="cb-chat">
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
      {!started && (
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
      {error && <p className="cb-err">{error}</p>}
      <form
        className="cb-input"
        onSubmit={(e) => {
          e.preventDefault()
          send(draft)
        }}
      >
        <label className="skip" htmlFor={inputId}>
          Your message
        </label>
        <input
          id={inputId}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_CHARS}
          placeholder={ph}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoComplete="off"
        />
        <button className="pill dark" type="submit" disabled={pending || !draft.trim()}>
          Send <sub>→</sub>
        </button>
      </form>
      <p className="xs cb-note">{note}</p>
    </div>
  )
}
