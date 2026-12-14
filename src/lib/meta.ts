// Meta Graph API client for the FALCO Instagram account and Facebook Page.
//
// Setup this expects (Instagram API with Facebook Login, graph.facebook.com):
//   META_APP_SECRET            app secret, verifies webhook signatures
//   META_SYSTEM_USER_TOKEN     system user token from Business settings
//   META_PAGE_ID               the FALCO Facebook Page id
//   META_IG_USER_ID            the Instagram professional account id linked to the Page
//   META_WEBHOOK_VERIFY_TOKEN  any random string, also entered in the App Dashboard
//
// Page calls (Page posts, Page comments, all DMs) use the Page token, which
// is read once from the system user token. Instagram publishing, comments and
// insights use the system user token directly.

import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"

const GRAPH = "https://graph.facebook.com/v27.0"

const env = (name: string) => (process.env[name] || "").trim()

export type MetaConfig = { token: string; pageId: string; igId: string }

export function metaConfig(): MetaConfig | null {
  const token = env("META_SYSTEM_USER_TOKEN"), pageId = env("META_PAGE_ID"), igId = env("META_IG_USER_ID")
  return token && pageId && igId ? { token, pageId, igId } : null
}

export function metaMissingEnv(): string[] {
  return ["META_APP_SECRET", "META_SYSTEM_USER_TOKEN", "META_PAGE_ID", "META_IG_USER_ID", "META_WEBHOOK_VERIFY_TOKEN"].filter((n) => !env(n))
}

export class MetaError extends Error {
  constructor(message: string, public status: number, public code?: number) { super(message) }
}

type Params = Record<string, string | number | boolean | undefined>

async function graph<T>(method: "GET" | "POST", path: string, token: string, params: Params = {}): Promise<T> {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v))
  const url = `${GRAPH}/${path.replace(/^\//, "")}`
  // The token goes in the Authorization header so it never lands in a URL or a log.
  const res = await fetch(method === "GET" ? `${url}?${qs}` : url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: method === "POST" ? qs : undefined,
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  })
  const j = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } }
  if (!res.ok || j.error) throw new MetaError(j.error?.message || `Meta ${res.status}`, res.status, j.error?.code)
  return j as T
}

let pageTokenCache: { pageId: string; token: string } | null = null

async function pageToken(cfg: MetaConfig): Promise<string> {
  if (pageTokenCache?.pageId === cfg.pageId) return pageTokenCache.token
  const j = await graph<{ access_token?: string }>("GET", cfg.pageId, cfg.token, { fields: "access_token" })
  if (!j.access_token) throw new MetaError("The system user has no access to the Page.", 403)
  pageTokenCache = { pageId: cfg.pageId, token: j.access_token }
  return j.access_token
}

// ──────────────────────────── connection check ───────────────────────

export async function checkConnection(cfg: MetaConfig) {
  const [ig, page] = await Promise.allSettled([
    graph<{ username?: string; followers_count?: number }>("GET", cfg.igId, cfg.token, { fields: "username,followers_count" }),
    graph<{ name?: string; followers_count?: number }>("GET", cfg.pageId, cfg.token, { fields: "name,followers_count" }),
  ])
  const fail = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? (r.reason instanceof Error ? r.reason.message : "failed") : null)
  return {
    instagram: ig.status === "fulfilled" ? { ok: true as const, name: ig.value.username || cfg.igId } : { ok: false as const, error: fail(ig) },
    facebook: page.status === "fulfilled" ? { ok: true as const, name: page.value.name || cfg.pageId } : { ok: false as const, error: fail(page) },
  }
}

// ──────────────────────────── publishing ─────────────────────────────

export type MediaType = "image" | "video"

/** Step 1 on Instagram: create the media container. Images must be JPEG. */
export async function igCreateContainer(cfg: MetaConfig, p: { mediaType: MediaType; mediaUrl: string; caption: string; aiGenerated: boolean; trial?: boolean }): Promise<string> {
  const j = await graph<{ id: string }>("POST", `${cfg.igId}/media`, cfg.token, {
    // Reels go to the Reels tab only, not the profile grid or followers' Feed (Patrick, 12/14).
    ...(p.mediaType === "video" ? { media_type: "REELS", video_url: p.mediaUrl, share_to_feed: false } : { image_url: p.mediaUrl }),
    caption: p.caption,
    ...(p.aiGenerated ? { is_ai_generated: true } : {}),
    // A trial reel goes to non-followers only. MANUAL means it becomes a normal reel only when graduated in the app.
    ...(p.trial && p.mediaType === "video" ? { trial_params: JSON.stringify({ graduation_strategy: "MANUAL" }) } : {}),
  })
  return j.id
}

/** FINISHED means ready to publish. Video containers sit IN_PROGRESS while Meta transcodes. */
export async function igContainerStatus(cfg: MetaConfig, containerId: string): Promise<string> {
  const j = await graph<{ status_code?: string }>("GET", containerId, cfg.token, { fields: "status_code" })
  return j.status_code || "IN_PROGRESS"
}

/** Step 2 on Instagram: publish the finished container. Returns the media id. */
export async function igPublish(cfg: MetaConfig, containerId: string): Promise<string> {
  const j = await graph<{ id: string }>("POST", `${cfg.igId}/media_publish`, cfg.token, { creation_id: containerId })
  return j.id
}

/** Publish to the Facebook Page. Video goes up as a regular Page video post. */
export async function fbPublish(cfg: MetaConfig, p: { mediaType: MediaType; mediaUrl: string; caption: string }): Promise<string> {
  const token = await pageToken(cfg)
  if (p.mediaType === "video") {
    const j = await graph<{ id: string }>("POST", `${cfg.pageId}/videos`, token, { file_url: p.mediaUrl, description: p.caption })
    return j.id
  }
  const j = await graph<{ id: string; post_id?: string }>("POST", `${cfg.pageId}/photos`, token, { url: p.mediaUrl, caption: p.caption })
  return j.post_id || j.id
}

// ──────────────────────────── metrics ────────────────────────────────

type InsightRow = { name: string; values?: Array<{ value?: number }>; total_value?: { value?: number } }

export async function igMediaMetrics(cfg: MetaConfig, mediaId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  // Counts that are always readable, so a rejected insights metric never leaves the day empty.
  const basic = await graph<{ like_count?: number; comments_count?: number }>("GET", mediaId, cfg.token, { fields: "like_count,comments_count" })
  out.likes = basic.like_count ?? 0
  out.comments = basic.comments_count ?? 0
  try {
    const j = await graph<{ data?: InsightRow[] }>("GET", `${mediaId}/insights`, cfg.token, { metric: "reach,views,shares,saved,total_interactions" })
    for (const row of j.data ?? []) out[row.name] = row.values?.[0]?.value ?? row.total_value?.value ?? 0
  } catch { /* insights can lag up to 48 hours or reject a metric for a media type */ }
  // Watch time (milliseconds) for reels, asked separately: Instagram rejects the
  // whole request when one metric doesn't apply, and images have no watch time.
  // social-growth.ts turns the average into the share of the video watched.
  try {
    const w = await graph<{ data?: InsightRow[] }>("GET", `${mediaId}/insights`, cfg.token, { metric: "ig_reels_avg_watch_time,ig_reels_video_view_total_time" })
    for (const row of w.data ?? []) out[row.name] = row.values?.[0]?.value ?? row.total_value?.value ?? 0
  } catch { /* not a reel, or not readable yet */ }
  // Skip rate: the share of views swiped away in the first 3 seconds, the hook
  // score. Meta marks it in development, so it gets its own request and a
  // rejection never costs the metrics above.
  try {
    const k = await graph<{ data?: InsightRow[] }>("GET", `${mediaId}/insights`, cfg.token, { metric: "reels_skip_rate" })
    for (const row of k.data ?? []) out[row.name] = row.values?.[0]?.value ?? row.total_value?.value ?? 0
  } catch { /* not a reel, not readable yet, or not offered for this account */ }
  return out
}

export async function igAccountMetrics(cfg: MetaConfig): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  const acct = await graph<{ followers_count?: number; media_count?: number }>("GET", cfg.igId, cfg.token, { fields: "followers_count,media_count" })
  out.followers = acct.followers_count ?? 0
  out.media = acct.media_count ?? 0
  try {
    const j = await graph<{ data?: InsightRow[] }>("GET", `${cfg.igId}/insights`, cfg.token, {
      metric: "reach,views,accounts_engaged,total_interactions", period: "day", metric_type: "total_value",
    })
    for (const row of j.data ?? []) out[row.name] = row.total_value?.value ?? row.values?.[0]?.value ?? 0
  } catch { /* some account metrics are unavailable under 100 followers */ }
  return out
}

export async function fbPostMetrics(cfg: MetaConfig, postId: string): Promise<Record<string, number>> {
  const token = await pageToken(cfg)
  const j = await graph<{ likes?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } }; shares?: { count?: number } }>(
    "GET", postId, token, { fields: "likes.summary(true).limit(0),comments.summary(true).limit(0),shares" })
  return { likes: j.likes?.summary?.total_count ?? 0, comments: j.comments?.summary?.total_count ?? 0, shares: j.shares?.count ?? 0 }
}

export async function fbPageMetrics(cfg: MetaConfig): Promise<Record<string, number>> {
  const j = await graph<{ followers_count?: number; fan_count?: number }>("GET", cfg.pageId, await pageToken(cfg), { fields: "followers_count,fan_count" })
  return { followers: j.followers_count ?? 0, likes: j.fan_count ?? 0 }
}

// ──────────────────────────── media links ────────────────────────────

/** The live post plus a playable file or picture, so the CRM can show what went out. */
export type MediaLink = { permalink: string | null; videoUrl: string | null; imageUrl: string | null }

const httpsUrl = (v: unknown, base = ""): string | null => {
  if (typeof v !== "string" || !v) return null
  const url = v.startsWith("/") && base ? base + v : v
  return url.startsWith("https://") ? url : null
}

// One request for all ids. If it fails (one deleted post fails the whole batch), ask per id.
async function mediaLinks(token: string, ids: string[], fields: string, pick: (j: Record<string, unknown>) => MediaLink): Promise<Map<string, MediaLink>> {
  const out = new Map<string, MediaLink>()
  const list = [...new Set(ids)].slice(0, 50)
  if (!list.length) return out
  try {
    const j = await graph<Record<string, Record<string, unknown>>>("GET", "", token, { ids: list.join(","), fields })
    for (const id of list) if (j[id]) out.set(id, pick(j[id]))
  } catch {
    const each = await Promise.allSettled(list.map((id) => graph<Record<string, unknown>>("GET", id, token, { fields })))
    each.forEach((r, i) => { if (r.status === "fulfilled") out.set(list[i], pick(r.value)) })
  }
  return out
}

/** Instagram media: permalink, and the video file plus cover (reels) or the picture. The file URLs expire, so read them fresh. */
export function igMediaLinks(cfg: MetaConfig, mediaIds: string[]): Promise<Map<string, MediaLink>> {
  return mediaLinks(cfg.token, mediaIds, "permalink,media_type,media_url,thumbnail_url", (j) => j.media_type === "VIDEO"
    ? { permalink: httpsUrl(j.permalink), videoUrl: httpsUrl(j.media_url), imageUrl: httpsUrl(j.thumbnail_url) }
    : { permalink: httpsUrl(j.permalink), videoUrl: null, imageUrl: httpsUrl(j.media_url) })
}

/** Facebook Page videos (fbPublish returns the video id) or photo posts (it returns the post id). */
export async function fbMediaLinks(cfg: MetaConfig, ids: string[], kind: "video" | "post"): Promise<Map<string, MediaLink>> {
  if (!ids.length) return new Map()
  const token = await pageToken(cfg)
  return kind === "video"
    ? mediaLinks(token, ids, "permalink_url,source,picture", (j) => ({ permalink: httpsUrl(j.permalink_url, "https://www.facebook.com"), videoUrl: httpsUrl(j.source), imageUrl: httpsUrl(j.picture) }))
    : mediaLinks(token, ids, "permalink_url,full_picture", (j) => ({ permalink: httpsUrl(j.permalink_url, "https://www.facebook.com"), videoUrl: null, imageUrl: httpsUrl(j.full_picture) }))
}

// ──────────────────────────── comments and DMs ───────────────────────

export type InboundComment = { id: string; text: string; fromId: string | null; fromName: string | null; at: string | null; parentId: string }

export async function igComments(cfg: MetaConfig, mediaId: string): Promise<InboundComment[]> {
  const j = await graph<{ data?: Array<{ id: string; text?: string; username?: string; timestamp?: string; from?: { id?: string } }> }>(
    "GET", `${mediaId}/comments`, cfg.token, { fields: "id,text,username,timestamp,from", limit: 50 })
  return (j.data ?? [])
    .filter((c) => c.from?.id !== cfg.igId)
    .map((c) => ({ id: c.id, text: c.text || "", fromId: c.from?.id ?? null, fromName: c.username ?? null, at: c.timestamp ?? null, parentId: mediaId }))
}

export async function fbComments(cfg: MetaConfig, postId: string): Promise<InboundComment[]> {
  const j = await graph<{ data?: Array<{ id: string; message?: string; created_time?: string; from?: { id?: string; name?: string } }> }>(
    "GET", `${postId}/comments`, await pageToken(cfg), { fields: "id,message,created_time,from", limit: 50 })
  return (j.data ?? [])
    .filter((c) => c.from?.id !== cfg.pageId)
    .map((c) => ({ id: c.id, text: c.message || "", fromId: c.from?.id ?? null, fromName: c.from?.name ?? null, at: c.created_time ?? null, parentId: postId }))
}

export async function replyToComment(cfg: MetaConfig, platform: "instagram" | "facebook", commentId: string, message: string): Promise<void> {
  if (platform === "instagram") await graph("POST", `${commentId}/replies`, cfg.token, { message })
  else await graph("POST", `${commentId}/comments`, await pageToken(cfg), { message })
}

/** Instagram and Messenger DMs both send through the Page. Only inside the 24 hour window. */
export async function sendDm(cfg: MetaConfig, recipientId: string, text: string): Promise<void> {
  await graph("POST", `${cfg.pageId}/messages`, await pageToken(cfg), {
    recipient: JSON.stringify({ id: recipientId }), message: JSON.stringify({ text }), messaging_type: "RESPONSE",
  })
}

// ──────────────────────────── webhook signature ──────────────────────

/** Meta signs the raw body with the app secret: X-Hub-Signature-256: sha256=<hex>. */
export function validMetaSignature(rawBody: string, header: string | null): boolean {
  const secret = env("META_APP_SECRET")
  if (!secret || !header?.startsWith("sha256=")) return false
  const want = Buffer.from(createHmac("sha256", secret).update(rawBody, "utf8").digest("hex"), "hex")
  const got = Buffer.from(header.slice(7), "hex")
  return want.length === got.length && timingSafeEqual(want, got)
}
