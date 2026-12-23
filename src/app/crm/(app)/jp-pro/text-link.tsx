"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { smsLink, type Result } from "@/lib/jp-pro"
import type { TextScript } from "@/lib/jp-scripts"

// Tapping the same text again soon after (say, he backed out) is still one text.
const tapped = new Map<string, number>()
const SAME_TEXT_MS = 10 * 60_000

/** Opens the phone's texting app filled in, and logs the text as sent. The CRM
 *  cannot see whether he pressed send, so it takes the tap as his word. */
export function TextLink({ leadId, digits, text, className, children }: { leadId: string; digits: string; text: TextScript; className: string; children: React.ReactNode }) {
  const router = useRouter()
  const [state, setState] = useState<"" | "sent" | "err">("")

  async function log(result: Result) {
    const key = `${leadId}|${digits}|${text.title}`
    if (Date.now() - (tapped.get(key) ?? 0) < SAME_TEXT_MS) return
    tapped.set(key, Date.now())
    try {
      // keepalive: the save must finish even as the phone switches to Messages.
      const res = await fetch("/api/crm/jp-pro", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ id: leadId, action: "result", result, note: text.title }) })
      if (!res.ok) throw new Error()
      setState("sent")
    } catch {
      tapped.delete(key)
      setState("err")
    }
    router.refresh()
  }

  return (
    <>
      <a className={className} href={smsLink(digits, text.body)} onClick={() => void log(text.result)}>{state === "sent" ? "Sent" : children}</a>
      {state === "err" ? <span role="alert" className="jp-late">Not logged. Tap Sent text above.</span> : null}
    </>
  )
}
