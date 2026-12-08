// Meta webhook for the FALCO Instagram account and Facebook Page.
//
// GET   the one-time verification handshake from the App Dashboard:
//       echo hub.challenge when hub.verify_token matches META_WEBHOOK_VERIFY_TOKEN.
// POST  comment and message notifications. The raw body must carry a valid
//       X-Hub-Signature-256 (HMAC of the body with META_APP_SECRET), or it is
//       rejected. New items are stored once (external_id is unique) and
//       sorted after the response, so Meta always gets a fast 200.
//
// Meta delivers comments and messages from the public only after the app has
// Advanced Access. Until then /api/cron/social polls comments instead.

import { NextRequest, NextResponse, after } from "next/server"
import { metaConfig, validMetaSignature } from "@/lib/meta"
import { type Inbound, ingest, triage } from "@/lib/social"

export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams
  const token = (process.env.META_WEBHOOK_VERIFY_TOKEN || "").trim()
  if (token && p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === token) {
    return new NextResponse(p.get("hub.challenge") || "", { status: 200, headers: { "content-type": "text/plain" } })
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 })
}

type Messaging = { sender?: { id?: string }; timestamp?: number; message?: { mid?: string; text?: string; is_echo?: boolean } }
type Change = { field?: string; value?: Record<string, unknown> }
type Payload = { object?: string; entry?: Array<{ id?: string; messaging?: Messaging[]; changes?: Change[] }> }

const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : null)
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {})

function parse(payload: Payload, own: Set<string>): Inbound[] {
  const platform = payload.object === "instagram" ? "instagram" : payload.object === "page" ? "facebook" : null
  if (!platform) return []
  const out: Inbound[] = []
  for (const entry of payload.entry ?? []) {
    for (const m of entry.messaging ?? []) {
      const from = m.sender?.id
      if (!m.message?.mid || m.message.is_echo || !from || own.has(from)) continue
      out.push({ platform, kind: "dm", externalId: m.message.mid, parentId: null, fromId: from, fromName: null,
        body: m.message.text || "(attachment)", at: m.timestamp ? new Date(m.timestamp).toISOString() : null })
    }
    for (const c of entry.changes ?? []) {
      const v = obj(c.value), from = obj(v.from)
      const fromId = str(from.id)
      if (fromId && own.has(fromId)) continue
      if (platform === "instagram" && c.field === "comments") {
        const id = str(v.id)
        if (id) out.push({ platform, kind: "comment", externalId: id, parentId: str(obj(v.media).id), fromId, fromName: str(from.username), body: str(v.text) || "", at: null })
      } else if (platform === "facebook" && c.field === "feed" && v.item === "comment" && v.verb === "add") {
        const id = str(v.comment_id)
        if (id) out.push({ platform, kind: "comment", externalId: id, parentId: str(v.post_id), fromId, fromName: str(from.name), body: str(v.message) || "", at: null })
      }
    }
  }
  return out
}

export async function POST(req: NextRequest) {
  const raw = await req.text()
  if (!validMetaSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Bad signature" }, { status: 401 })
  }
  const cfg = metaConfig()
  if (!cfg) return NextResponse.json({ ok: true })
  let payload: Payload
  try { payload = JSON.parse(raw) as Payload } catch { return NextResponse.json({ ok: true }) }
  const ids = await ingest(parse(payload, new Set([cfg.igId, cfg.pageId]))).catch(() => [] as string[])
  if (ids.length) after(async () => { await triage(ids).catch(() => console.error("social triage failed")) })
  return NextResponse.json({ ok: true })
}
