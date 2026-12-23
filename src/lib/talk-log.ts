// Talk to log: the pieces both the lead page and the server use. No imports
// beyond types, so the browser can load it and the tests can too.
//
// What is recorded is the operator's own spoken memo after a call or a door
// knock, never a phone call. It fills the activity form; he presses Save.

import type { DialerChannel, DialerNextAction, DialerOutcome } from "@/lib/dialer-types"

export const MAX_MEMO_SECONDS = 120
/** Two minutes at 128 kbps is about 2 MB. Vercel refuses bodies over 4.5 MB. */
export const MAX_MEMO_BYTES = 4 * 1024 * 1024
export const MIN_MEMO_BYTES = 1000
export const MAX_MEMO_CHARS = 4000

export type LogChannel = Exclude<DialerChannel, "mail">
export const LOG_CHANNELS: { key: LogChannel; label: string }[] = [
  { key: "call", label: "Call" }, { key: "voicemail", label: "Voicemail" }, { key: "text", label: "Text" }, { key: "email", label: "Email" },
  { key: "door_knock", label: "Door" }, { key: "flyer_left", label: "Flyer" }, { key: "note", label: "Note" },
]
const OUTCOMES_FOR: Record<LogChannel, DialerOutcome[]> = {
  call: ["connected", "no_answer", "callback_requested", "booked", "not_interested", "wrong_number", "hung_up", "do_not_call"],
  voicemail: ["voicemail_left", "do_not_call"],
  text: ["note_only", "connected", "callback_requested", "not_interested", "do_not_call"],
  email: ["note_only", "connected", "callback_requested", "not_interested", "do_not_call"],
  door_knock: ["connected", "no_answer", "callback_requested", "not_interested", "do_not_call"],
  flyer_left: ["note_only", "do_not_call"],
  note: ["note_only"],
}
/** The outcomes a channel can have. No channel picked yet: every outcome a contact can have. */
export function outcomesFor(channel: LogChannel | ""): DialerOutcome[] {
  return channel ? OUTCOMES_FOR[channel] : [...new Set((Object.keys(OUTCOMES_FOR) as LogChannel[]).flatMap((c) => OUTCOMES_FOR[c]))]
}

/** What the memo fills in. An empty string is "not said", never a guess. */
export type MemoFill = {
  channel: LogChannel | ""
  outcome: DialerOutcome | ""
  notes: string
  nextAction: DialerNextAction | ""
  /** Central wall clock, "YYYY-MM-DDTHH:MM", the shape a datetime-local field takes. */
  followUp: string
  /** The owner asked not to be contacted. */
  stop: boolean
  /** Things to check before saving, in words. */
  checks: string[]
}

const CONTACT = "(?:call(?:ing|ed)?|contact(?:ing|ed)?|text(?:ing|ed)?|messag(?:e|ing)|mail(?:ing)?|writ(?:e|ing)|bother(?:ing|ed)?|knock(?:ing)?|com(?:e|ing) (?:back|by|over|around|here)|visit(?:ing)?|reach(?:ing)? out|show(?:ing)? up)"
const STOP_PATTERNS = [
  `\\b(?:do not|don['\u2019]?t|never|not to|to not)\\s+(?:ever\\s+|even\\s+)?${CONTACT}\\b`,
  `\\b(?:stop|quit)\\s+${CONTACT}\\b`,
  "\\b(?:take|took|get|remove|scratch|keep)\\s+(?:me|him|her|them|us|it|this (?:one|number|house|lead)|the (?:house|number|owner))\\s+off\\b",
  "\\bremove\\s+(?:me|him|her|them|us)\\b",
  "\\bleave\\s+(?:me|him|her|them|us)\\s+(?:the hell\\s+)?alone\\b",
  "\\bno (?:more|further) (?:calls?|contact|texts?|letters?|visits?|mail|messages?)\\b",
  "\\bdo[- ]not[- ](?:call|contact)\\b",
  "\\bcease and desist\\b",
].map((p) => new RegExp(p, "gi"))
// "Don't call before noon" and "not to come by on Sunday" are about timing, not a refusal.
const TIMED = /^\s*(?:me |him |her |them |us |back )?(?:before|until|till|til|unless|so early|so late|that early|that late|too early|too late|in the|during|while|at (?:work|night|\d)|on (?:sun|mon|tue|wed|thu|fri|sat)\w*|today|tonight|tomorrow|this (?:week|morning|afternoon|evening)|right now|yet)\b/i
const FOR_GOOD = /\b(?:again|any ?more|ever|at all)\b/i

/** The words that read as "do not contact me", or null. Errs toward stopping:
 *  a false alarm costs one look, a missed one costs an owner's trust. */
export function stopWords(text: string): string | null {
  for (const re of STOP_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const after = text.slice(m.index + m[0].length)
      const sentence = after.split(/[.!?\n]/)[0]
      if (TIMED.test(after) && !FOR_GOOD.test(sentence)) continue
      return (m[0] + sentence).trim().slice(0, 90)
    }
  }
  return null
}

const WALL = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/

/** "Tuesday, December 29, 2026 at 1:00 PM Central" for a wall-clock value. It
 *  reads the digits only, so the phone's own time zone cannot move it. */
export function centralLabel(wall: string): string {
  const m = WALL.exec(wall)
  if (!m) return ""
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]))
  const day = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
  return `${day} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} Central`
}

/** The recording format to ask for. Safari's long-standing format is mp4 and
 *  Chrome's is webm; each is asked for its own first. "" lets the browser pick. */
export function memoType(supported: (type: string) => boolean, apple: boolean): string {
  const webm = ["audio/webm;codecs=opus", "audio/webm"], mp4 = ["audio/mp4"]
  return (apple ? [...mp4, ...webm] : [...webm, ...mp4]).find(supported) ?? ""
}

/** The audio container, from the file's own first bytes. Null when it is not
 *  one a browser records, whatever its label says. */
export function memoContainer(b: Uint8Array): { type: string; name: string } | null {
  if (b.length < 12) return null
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { type: "audio/webm", name: "memo.webm" }
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return { type: "audio/mp4", name: "memo.mp4" }
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return { type: "audio/ogg", name: "memo.ogg" }
  return null
}
