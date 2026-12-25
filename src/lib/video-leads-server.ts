// Video to lead tracking, the database half. Every read is small and by an
// indexed key (the database is on the Nano tier), and every one fails soft:
// before migration 20261226000400 is applied the forms save exactly as they
// did, and the CRM says the numbers are not available yet.
import "server-only"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { type VideoLeadPost, type VideoLeadRow, captionStart, parseVideoCode, videoCodeRange, videoLeadRows } from "@/lib/video-leads"

const WINDOW_DAYS = 60
const PAGE = 1000
const MAX_PAGES = 5

/** The published post a code stands for. Null for a malformed, unknown or ambiguous code. */
export async function postForVideoCode(raw: unknown): Promise<string | null> {
  const range = videoCodeRange(parseVideoCode(raw) ?? "")
  if (!range || !supabaseAdmin) return null
  try {
    const { data, error } = await supabaseAdmin.from("social_posts").select("id")
      .gte("id", range[0]).lte("id", range[1]).eq("status", "published").limit(2)
    // Two posts sharing six characters is rare; when it happens neither is credited rather than guessing.
    if (error || data?.length !== 1) return null
    return String(data[0].id)
  } catch { return null }
}

/** One visit from a reply link: adds 1 to that post's row for today. One row per post per day, never one per visit. */
export async function countVideoVisit(raw: unknown): Promise<boolean> {
  const postId = await postForVideoCode(raw)
  if (!postId || !supabaseAdmin) return false
  try {
    const { error } = await supabaseAdmin.rpc("bump_social_video_visit", { p_post: postId })
    return !error
  } catch { return false }
}

export type VideoLeadTable = { ready: true; days: number; rows: VideoLeadRow[]; videos: number; capped: boolean; visitsReady: boolean } | { ready: false }

/**
 * Per video, last 60 days: keyword comments, visits from the reply link and
 * forms submitted. isKeyword is social.ts keywordReply, passed in so the form
 * intake (which imports this file) does not pull in the Meta client.
 */
export async function videoLeadTable(isKeyword: (body: string) => boolean): Promise<VideoLeadTable> {
  const db = supabaseAdmin
  if (!db) return { ready: false }
  try {
    const since = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString()
    const posts = await db.from("social_posts").select("id,caption,video_id,published_at,ig_media_id,fb_post_id")
      .eq("status", "published").gte("published_at", since).order("published_at", { ascending: false }).limit(500)
    if (posts.error) return { ready: false }

    // Comments carry the id of the media they were left on in parent_id.
    const parents: string[] = []
    let capped = false
    for (let page = 0; ; page++) {
      if (page === MAX_PAGES) { capped = true; break }
      const { data, error } = await db.from("social_interactions").select("parent_id,body")
        .eq("kind", "comment").gte("received_at", since).order("received_at", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
      if (error) return { ready: false }
      for (const c of (data ?? []) as { parent_id: string | null; body: string }[]) if (c.parent_id && isKeyword(c.body)) parents.push(c.parent_id)
      if ((data ?? []).length < PAGE) break
    }

    // Only rows that came from a video are read: both tables have a partial index for exactly this.
    const forms: string[] = []
    for (const table of ["homeowner_requests", "general_inquiries"] as const) {
      const { data, error } = await db.from(table).select("social_post_id").not("social_post_id", "is", null)
        .gte("submitted_at", since).order("submitted_at", { ascending: false }).limit(PAGE)
      if (error) return { ready: false }
      for (const f of (data ?? []) as { social_post_id: string }[]) forms.push(f.social_post_id)
    }

    const visits = await db.from("social_video_visits").select("post_id,visits").gte("day", since.slice(0, 10)).limit(PAGE * MAX_PAGES)
    const list = (posts.data ?? []) as VideoLeadPost[]
    return {
      ready: true, days: WINDOW_DAYS, videos: list.length, capped, visitsReady: !visits.error,
      rows: videoLeadRows(list, parents, forms, (visits.data ?? []) as { post_id: string; visits: number }[]),
    }
  } catch { return { ready: false } }
}

/** For the inbox: which recent submissions on this tab came from a video, as submission id -> caption start. */
export async function videoCaptionsForInbox(table: "homeowner_requests" | "general_inquiries", limit = 200): Promise<Record<string, string>> {
  const db = supabaseAdmin
  if (!db) return {}
  try {
    const { data, error } = await db.from(table).select("id,social_post_id").not("social_post_id", "is", null)
      .order("submitted_at", { ascending: false }).limit(limit)
    const rows = (error ? [] : data ?? []) as { id: string | number; social_post_id: string }[]
    if (!rows.length) return {}
    const ids = [...new Set(rows.map((r) => r.social_post_id))].slice(0, 100)
    const posts = await db.from("social_posts").select("id,caption,video_id").in("id", ids)
    const label = new Map(((posts.data ?? []) as { id: string; caption: string | null; video_id: string | null }[])
      .map((p) => [p.id, captionStart(p.caption) || p.video_id || "a video"]))
    return Object.fromEntries(rows.flatMap((r) => (label.has(r.social_post_id) ? [[String(r.id), label.get(r.social_post_id)!]] : [])))
  } catch { return {} }
}
