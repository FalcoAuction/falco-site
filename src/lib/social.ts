// Social queue logic on top of src/lib/meta.ts: publish what is due, snapshot
// metrics, pull in comments and DMs, and answer them.
//
// Reply rules (Patrick, 2026-12-08: "auto simple, queue the rest"):
//   - Only fixed, pre-written text is ever sent automatically, and only when
//     SOCIAL_AUTO_REPLY=1. A short thank-you style comment gets a thank-you.
//     A first DM gets one automatic acknowledgment and still lands in the
//     queue for Patrick.
//   - Anything that touches money, a property, a legal situation or a
//     complaint is never auto-answered. It waits in /crm/social.
//   - AI only drafts. An AI draft is never sent without Patrick approving it,
//     and drafting runs only when paid APIs are enabled.

import "server-only"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { paidDataEnabled } from "@/lib/paid-data"
import {
  type InboundComment, type MetaConfig, fbComments, fbPageMetrics, fbPostMetrics, fbPublish, igAccountMetrics,
  igComments, igContainerStatus, igCreateContainer, igMediaMetrics, igPublish, metaConfig, replyToComment, sendDm,
} from "@/lib/meta"
import { videoCode, withVideoCode } from "@/lib/video-leads"

export const SOCIAL_BUCKET = "social-media"
export const MAX_CAPTION = 2200
export const MAX_REPLY = 900
const MAX_ATTEMPTS = 3
const DM_WINDOW_MS = 24 * 3600 * 1000

export type SocialPost = {
  id: string; media_type: "image" | "video"; media_url: string; storage_path: string | null; caption: string
  to_instagram: boolean; to_facebook: boolean; is_ai_generated: boolean; ig_trial: boolean; scheduled_at: string
  status: "scheduled" | "publishing" | "published" | "failed" | "canceled"
  ig_container_id: string | null; ig_media_id: string | null; fb_post_id: string | null
  attempts: number; error: string | null; published_at: string | null; created_at: string; updated_at: string
  video_id?: string | null
}

export type SocialInteraction = {
  id: string; platform: "instagram" | "facebook"; kind: "comment" | "dm"; external_id: string; parent_id: string | null
  from_id: string | null; from_name: string | null; body: string; received_at: string
  status: "new" | "needs_review" | "auto_replied" | "replied" | "ignored" | "failed"
  triage: string | null; draft_reply: string | null; sent_reply: string | null; sent_at: string | null; error: string | null
}

const now = () => new Date().toISOString()
const errText = (e: unknown) => (e instanceof Error ? e.message : "failed").slice(0, 300)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** No em or en dashes in anything public (house rule for all customer-facing copy). */
export const cleanCopy = (s: string) => s.replace(/\s*[—–]\s*/g, ", ").trim()

// ──────────────────────────── publishing ─────────────────────────────

/** Publish every post whose time has come. Safe to run from overlapping crons. */
export async function publishDue(limit = 5, maxWaitMs = 60_000): Promise<{ published: number; pending: number; failed: number }> {
  const cfg = metaConfig()
  const out = { published: 0, pending: 0, failed: 0 }
  if (!cfg || !supabaseAdmin) return out
  const { data } = await supabaseAdmin.from("social_posts").select("*")
    .in("status", ["scheduled", "publishing"]).lte("scheduled_at", now()).order("scheduled_at").limit(limit)
  for (const row of (data ?? []) as SocialPost[]) {
    const result = await publishPost(cfg, row, maxWaitMs)
    if (result === "published") out.published++
    else if (result === "failed") out.failed++
    else if (result === "pending") out.pending++
  }
  return out
}

export async function publishPost(cfg: MetaConfig, row: SocialPost, maxWaitMs = 60_000): Promise<"published" | "pending" | "failed" | "skipped"> {
  if (!supabaseAdmin) return "skipped"
  const db = supabaseAdmin
  // Claim the row: only one run moves a given updated_at forward.
  const claim = await db.from("social_posts").update({ status: "publishing", updated_at: now() })
    .eq("id", row.id).eq("updated_at", row.updated_at).in("status", ["scheduled", "publishing"]).select("id")
  if (!claim.data?.length) return "skipped"
  const save = (patch: Partial<SocialPost>) => db.from("social_posts").update({ ...patch, updated_at: now() }).eq("id", row.id)

  let igMediaId = row.ig_media_id, fbPostId = row.fb_post_id, containerId = row.ig_container_id
  let pending = false
  const errors: string[] = []

  if (row.to_instagram && !igMediaId) {
    try {
      if (!containerId) {
        containerId = await igCreateContainer(cfg, { mediaType: row.media_type, mediaUrl: row.media_url, caption: row.caption, aiGenerated: row.is_ai_generated, trial: row.ig_trial })
        await save({ ig_container_id: containerId })
      }
      const deadline = Date.now() + maxWaitMs
      let status = await igContainerStatus(cfg, containerId)
      while (status === "IN_PROGRESS" && Date.now() < deadline) { await sleep(8000); status = await igContainerStatus(cfg, containerId) }
      if (status === "FINISHED") {
        igMediaId = await igPublish(cfg, containerId)
        await save({ ig_media_id: igMediaId })
      } else if (status === "PUBLISHED") {
        // A previous run published it but died before saving. Do not publish twice.
        igMediaId = containerId
        await save({ ig_media_id: igMediaId })
      } else if (status === "IN_PROGRESS") {
        pending = true
      } else {
        containerId = null
        await save({ ig_container_id: null })
        throw new Error(`Instagram could not process the media (${status})`)
      }
    } catch (e) { errors.push(`Instagram: ${errText(e)}`) }
  }

  if (row.to_facebook && !fbPostId) {
    try {
      fbPostId = await fbPublish(cfg, { mediaType: row.media_type, mediaUrl: row.media_url, caption: row.caption })
      await save({ fb_post_id: fbPostId })
    } catch (e) { errors.push(`Facebook: ${errText(e)}`) }
  }

  if (errors.length) {
    const attempts = row.attempts + 1
    const giveUp = attempts >= MAX_ATTEMPTS
    await save({ status: giveUp ? "failed" : "scheduled", attempts, error: errors.join(" | ") })
    return giveUp ? "failed" : "pending"
  }
  if (pending) { await save({ error: null }); return "pending" }
  await save({ status: "published", published_at: now(), error: null })
  if (row.storage_path) await db.storage.from(SOCIAL_BUCKET).remove([row.storage_path]).catch(() => null)
  return "published"
}

// ──────────────────────────── metrics ────────────────────────────────

export async function syncMetrics(): Promise<{ posts: number; errors: number }> {
  const cfg = metaConfig()
  const out = { posts: 0, errors: 0 }
  if (!cfg || !supabaseAdmin) return out
  const db = supabaseAdmin
  const day = now().slice(0, 10)
  const put = (subject: string, platform: "instagram" | "facebook", data: Record<string, number>) =>
    db.from("social_metrics").upsert({ subject, platform, day, data, updated_at: now() }, { onConflict: "subject,platform,day" })

  await igAccountMetrics(cfg).then((d) => put("account", "instagram", d)).catch(() => { out.errors++ })
  await fbPageMetrics(cfg).then((d) => put("account", "facebook", d)).catch(() => { out.errors++ })

  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const { data } = await db.from("social_posts").select("id,ig_media_id,fb_post_id")
    .eq("status", "published").gte("published_at", since).order("published_at", { ascending: false }).limit(60)
  for (const p of (data ?? []) as Pick<SocialPost, "id" | "ig_media_id" | "fb_post_id">[]) {
    if (p.ig_media_id) await igMediaMetrics(cfg, p.ig_media_id).then((d) => put(`post:${p.id}`, "instagram", d)).catch(() => { out.errors++ })
    if (p.fb_post_id) await fbPostMetrics(cfg, p.fb_post_id).then((d) => put(`post:${p.id}`, "facebook", d)).catch(() => { out.errors++ })
    out.posts++
  }
  return out
}

// ──────────────────────────── inbound ────────────────────────────────

export type Inbound = {
  platform: "instagram" | "facebook"; kind: "comment" | "dm"; externalId: string; parentId: string | null
  fromId: string | null; fromName: string | null; body: string; at: string | null
}

/** Insert what is new. external_id is unique, so repeats are dropped. Returns the new row ids. */
export async function ingest(items: Inbound[]): Promise<string[]> {
  if (!supabaseAdmin || !items.length) return []
  const rows = items.filter((i) => i.externalId).map((i) => ({
    platform: i.platform, kind: i.kind, external_id: i.externalId, parent_id: i.parentId, from_id: i.fromId,
    from_name: i.fromName, body: i.body.slice(0, 4000), received_at: i.at || now(),
  }))
  const { data } = await supabaseAdmin.from("social_interactions")
    .upsert(rows, { onConflict: "external_id", ignoreDuplicates: true }).select("id")
  return ((data ?? []) as { id: string }[]).map((r) => r.id)
}

/** Poll comments on recent posts. Covers the account until comment webhooks are approved. */
export async function pollComments(): Promise<number> {
  const cfg = metaConfig()
  if (!cfg || !supabaseAdmin) return 0
  const since = new Date(Date.now() - 14 * 86400000).toISOString()
  const { data } = await supabaseAdmin.from("social_posts").select("ig_media_id,fb_post_id")
    .eq("status", "published").gte("published_at", since).order("published_at", { ascending: false }).limit(30)
  const found: Inbound[] = []
  const add = (platform: "instagram" | "facebook", list: InboundComment[]) => {
    for (const c of list) found.push({ platform, kind: "comment", externalId: c.id, parentId: c.parentId, fromId: c.fromId, fromName: c.fromName, body: c.text, at: c.at })
  }
  for (const p of (data ?? []) as Pick<SocialPost, "ig_media_id" | "fb_post_id">[]) {
    if (p.ig_media_id) await igComments(cfg, p.ig_media_id).then((l) => add("instagram", l)).catch(() => null)
    if (p.fb_post_id) await fbComments(cfg, p.fb_post_id).then((l) => add("facebook", l)).catch(() => null)
  }
  return (await ingest(found)).length
}

// ──────────────────────────── triage and replies ─────────────────────

// Anything matching this is never answered automatically.
const SENSITIVE = /\$|\d{3,}|\b(price|worth|value|offer|cash|foreclos|auction my|sell my|lawyer|attorney|legal|sue|court|tax|probate|estate|lien|owe|debt|bankrupt|commission|fee|cost|charge|scam|fraud|fake|contract|license|complain|report|refund|evict|deadline)/i
const FRIENDLY = /\b(thanks|thank you|thx|love|great|awesome|nice|amazing|cool|congrats|helpful|good (job|stuff|work|info)|well done|needed this)\b/i
const GREETING = /^(hi|hello|hey|yo|good (morning|afternoon|evening)|info|interested)[\s!.]*$/i
const EMOJI_ONLY = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}‍️\s]+$/u

const THANKS = ["Thank you. We appreciate it.", "Thanks for watching.", "Appreciate you. Thank you."]
const DM_ACK = "Automatic reply: thanks for reaching out to FALCO. Patrick will answer you here personally. There is no cost to talk through your options."

// Videos end with "Comment GUIDE" or "Comment AGENT". The answer is a public reply with the page.
// No DM is sent: messaging a commenter needs Advanced Access, which the app does not have yet.
const KEYWORDS: Array<{ key: "guide" | "agent"; match: RegExp; replies: string[] }> = [
  { key: "guide", match: /\bguides?\b/i, replies: [
    "Here you go. The free guide is at falco.llc/guides. The link is in our bio too.",
    "The free guide is at falco.llc/guides. You can also tap the link in our bio.",
    "Thanks for asking. Read the free guide at falco.llc/guides or use the link in our bio.",
  ] },
  { key: "agent", match: /\bagents?\b/i, replies: [
    "Here you go. The referral terms are at falco.llc/agents. The link is in our bio too.",
    "The referral terms are at falco.llc/agents. You can also tap the link in our bio.",
    "Thanks for asking. See the referral terms at falco.llc/agents or use the link in our bio.",
  ] },
]

/**
 * A short comment that is just the keyword, such as "GUIDE", "guide please" or "Agent!". Anything longer goes to review.
 * With a video code the page in the reply names the video it was left on (falco.llc/guides?v=3fa9c2), so a form
 * sent from that visit can be counted for that video. Same wording and rotation either way.
 */
export function keywordReply(body: string, seed = 0, code?: string | null): { key: "guide" | "agent"; text: string } | null {
  const text = body.trim()
  if (!text || text.length > 30 || text.includes("?") || SENSITIVE.test(text)) return null
  const hits = KEYWORDS.filter((k) => k.match.test(text))
  if (hits.length !== 1) return null
  return { key: hits[0].key, text: withVideoCode(hits[0].replies[seed % hits[0].replies.length], hits[0].key, code) }
}

export function classify(kind: "comment" | "dm", body: string): "simple" | "review" {
  const text = body.trim()
  if (!text || text.length > 90 || text.includes("?") || SENSITIVE.test(text)) return "review"
  if (kind === "dm") return GREETING.test(text) ? "simple" : "review"
  return FRIENDLY.test(text) || EMOJI_ONLY.test(text) ? "simple" : "review"
}

const autoReplyOn = () => process.env.SOCIAL_AUTO_REPLY === "1"

/** The code for the video a comment was left on (parent_id is its Instagram media id or Facebook post id). Null when unknown: the reply then goes out without one. */
async function videoCodeForComment(row: Pick<SocialInteraction, "platform" | "parent_id">): Promise<string | null> {
  if (!supabaseAdmin || !row.parent_id) return null
  try {
    const { data } = await supabaseAdmin.from("social_posts").select("id")
      .eq(row.platform === "instagram" ? "ig_media_id" : "fb_post_id", row.parent_id).limit(1)
    return videoCode((data as { id: string }[] | null)?.[0]?.id)
  } catch { return null }
}

async function aiDraft(row: SocialInteraction): Promise<string | null> {
  const apiKey = (process.env.OPENAI_API_KEY || "").trim()
  if (!apiKey || !await paidDataEnabled()) return null
  const system = [
    "You draft replies for FALCO's Instagram and Facebook. FALCO is Patrick Armour, a licensed Tennessee auctioneer and affiliate broker who helps owners sell real estate and other assets by auction. There is no cost to the seller.",
    "Patrick reviews every draft before it is sent. Write one short reply in his voice: plain, warm, direct. At most 3 sentences.",
    "Never give legal, tax or financial advice. Never state or guess a price, value, timeline, outcome or fee. Never promise a result. Never discuss a specific property or case in public; invite a direct message or falco.llc instead.",
    "No em dashes, no hashtags, no emoji. Write the domain as falco.llc with no https.",
    "If the message is spam, hostile, or should not be answered, reply with exactly: SKIP",
  ].join("\n")
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.FALCO_AI_COMPOSE_MODEL || "gpt-5-mini",
        messages: [
          { role: "system", content: system },
          { role: "user", content: `${row.platform} ${row.kind === "dm" ? "direct message" : "public comment"} from ${row.from_name || "someone"}:\n${row.body.slice(0, 1500)}` },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    })
    if (!res.ok) return null
    const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
    const text = cleanCopy(j.choices?.[0]?.message?.content || "").slice(0, MAX_REPLY)
    return text && text !== "SKIP" ? text : null
  } catch { return null }
}

async function deliver(cfg: MetaConfig, row: SocialInteraction, text: string): Promise<void> {
  if (row.kind === "comment") return replyToComment(cfg, row.platform, row.external_id, text)
  if (!row.from_id) throw new Error("No sender id on this message.")
  if (Date.now() - new Date(row.received_at).getTime() > DM_WINDOW_MS) {
    throw new Error("Meta only allows a reply within 24 hours of their message. Answer this one in the app.")
  }
  return sendDm(cfg, row.from_id, text)
}

/** Sort new comments and DMs: auto-answer the simple ones, queue the rest with a draft. */
export async function triage(ids?: string[], limit = 25): Promise<{ auto: number; queued: number }> {
  const cfg = metaConfig()
  const out = { auto: 0, queued: 0 }
  if (!cfg || !supabaseAdmin) return out
  const db = supabaseAdmin
  let q = db.from("social_interactions").select("*").eq("status", "new").order("received_at").limit(limit)
  if (ids?.length) q = q.in("id", ids)
  const { data } = await q
  for (const row of (data ?? []) as SocialInteraction[]) {
    const verdict = classify(row.kind, row.body)
    // Claim it so a webhook run and a cron run never answer the same message twice.
    const claim = await db.from("social_interactions").update({ status: "needs_review", triage: verdict, updated_at: now() })
      .eq("id", row.id).eq("status", "new").select("id")
    if (!claim.data?.length) continue
    const save = (patch: Partial<SocialInteraction>) => db.from("social_interactions").update({ ...patch, updated_at: now() }).eq("id", row.id)

    let keyword = row.kind === "comment" ? keywordReply(row.body, row.external_id.length + row.body.length) : null
    if (keyword && autoReplyOn()) {
      try {
        // Looked up only when a reply is really going out, so a quiet run costs no extra read.
        keyword = keywordReply(row.body, row.external_id.length + row.body.length, await videoCodeForComment(row)) ?? keyword

        await deliver(cfg, row, keyword.text)
        await save({ status: "auto_replied", triage: `keyword_${keyword.key}`, sent_reply: keyword.text, sent_at: now() })
        out.auto++
        continue
      } catch (e) { await save({ error: errText(e) }) }
    } else if (verdict === "simple" && autoReplyOn()) {
      try {
        if (row.kind === "comment") {
          const text = THANKS[row.external_id.length % THANKS.length]
          await deliver(cfg, row, text)
          await save({ status: "auto_replied", sent_reply: text, sent_at: now() })
          out.auto++
          continue
        }
        // DM: one acknowledgment per person per day, and it still goes to Patrick.
        const since = new Date(Date.now() - DM_WINDOW_MS).toISOString()
        const prior = await db.from("social_interactions").select("id").eq("kind", "dm").eq("from_id", row.from_id ?? "")
          .eq("triage", "auto_ack").gte("received_at", since).limit(1)
        if (!prior.data?.length) {
          await deliver(cfg, row, DM_ACK)
          await save({ triage: "auto_ack" })
          out.auto++
        }
      } catch (e) { await save({ error: errText(e) }) }
    }
    const draft = await aiDraft(row)
    if (draft) await save({ draft_reply: draft })
    out.queued++
  }
  return out
}

/** Patrick approves or edits a reply in the CRM. */
export async function sendReply(id: string, text: string): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const cfg = metaConfig()
  if (!cfg) return { ok: false, error: "Meta is not connected yet.", status: 503 }
  if (!supabaseAdmin) return { ok: false, error: "Database unavailable.", status: 503 }
  const db = supabaseAdmin
  const body = cleanCopy(text).slice(0, MAX_REPLY)
  if (!body) return { ok: false, error: "The reply is empty.", status: 400 }
  const { data } = await db.from("social_interactions").select("*").eq("id", id).maybeSingle()
  const row = data as SocialInteraction | null
  if (!row || !["needs_review", "failed", "new"].includes(row.status)) return { ok: false, error: "Already handled.", status: 409 }
  const claim = await db.from("social_interactions").update({ status: "replied", updated_at: now() }).eq("id", id).eq("status", row.status).select("id")
  if (!claim.data?.length) return { ok: false, error: "Already handled.", status: 409 }
  try {
    await deliver(cfg, row, body)
    await db.from("social_interactions").update({ sent_reply: body, sent_at: now(), error: null, updated_at: now() }).eq("id", id)
    return { ok: true }
  } catch (e) {
    await db.from("social_interactions").update({ status: "failed", error: errText(e), updated_at: now() }).eq("id", id)
    return { ok: false, error: errText(e), status: 502 }
  }
}
