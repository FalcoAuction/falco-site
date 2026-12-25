// Video to lead tracking, the pure half: the short code a keyword reply
// carries, and the per-video numbers shown on /crm/social.
//
// The code identifies a POST, never a person. It is the first six hex
// characters of the post's own id, so nothing new is stored to issue one and
// the server finds the post again with one primary-key range read. There is no
// secret in it on purpose: every code is already public in a comment reply, so
// a signature would add length without stopping anyone from reusing one.
// What protects the numbers is that a code only counts if it resolves to
// exactly one published post; anything else is dropped and never stored.
//
// No imports: the public forms load this file in the browser.

export const VIDEO_CODE_LENGTH = 6
/** The key the visitor's browser keeps the code under, in sessionStorage only. */
export const VIDEO_CODE_STORAGE_KEY = "falco_v"
/** Under this many keyword comments a form rate is noise. */
export const MIN_COMMENTS_FOR_RATE = 10

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CODE = /^[0-9a-f]{6}$/

/** The code for a post id, or null when the id is not a uuid. */
export function videoCode(postId: string | null | undefined): string | null {
  const id = (postId ?? "").trim()
  return UUID.test(id) ? id.slice(0, VIDEO_CODE_LENGTH).toLowerCase() : null
}

/** A clean code or null. Tolerates capitals and the full stop a sentence leaves on the end of a link. */
export function parseVideoCode(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 12) return null
  const code = raw.trim().replace(/[.,!)]+$/, "").toLowerCase()
  return CODE.test(code) ? code : null
}

/** The lowest and highest post id a code can stand for (uuids sort by their bytes). */
export function videoCodeRange(code: string): [string, string] | null {
  const c = parseVideoCode(code)
  if (!c) return null
  return [`${c}00-0000-0000-0000-000000000000`, `${c}ff-ffff-ffff-ffff-ffffffffffff`]
}

/** Put the code on the reply's page, e.g. falco.llc/guides becomes falco.llc/guides?v=3fa9c2. The wording is untouched. */
export function withVideoCode(text: string, key: "guide" | "agent", code: string | null | undefined): string {
  const c = parseVideoCode(code)
  if (!c) return text
  const page = key === "guide" ? "falco.llc/guides" : "falco.llc/agents"
  // Only the first mention, and only where the page is not already followed by more of a path.
  return text.replace(new RegExp(`${page.replace(/\./g, "\\.")}(?![\\w/?])`), `${page}?v=${c}`)
}

// ──────────────────────────── per-video numbers ──────────────────────

export type VideoLeadPost = { id: string; caption: string | null; video_id?: string | null; published_at: string | null; ig_media_id: string | null; fb_post_id: string | null }
export type VideoLeadRow = {
  id: string; label: string; publishedAt: string | null
  comments: number; visits: number; forms: number
  /** Forms per keyword comment, 0 to 1. Null under MIN_COMMENTS_FOR_RATE. */
  rate: number | null
}

/** The start of a caption, cut at a word, for a table cell or an inbox line. */
export function captionStart(caption: string | null | undefined, max = 60): string {
  const line = (caption ?? "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? ""
  if (line.length <= max) return line
  const cut = line.slice(0, max)
  return `${cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : max).replace(/[\s,.;:]+$/, "")}...`
}

/**
 * One row per video. commentParents are the parent ids (Instagram media id or
 * Facebook post id) of comments that were just the keyword; formPosts and
 * visits are keyed by post id. Videos with nothing at all are left out.
 * Sorted for reading only: forms, then comments, then newest. This order is
 * never fed back into the posting queue.
 */
export function videoLeadRows(posts: VideoLeadPost[], commentParents: string[], formPosts: string[], visits: Array<{ post_id: string; visits: number }>): VideoLeadRow[] {
  const byParent = new Map<string, string>()
  for (const p of posts) {
    if (p.ig_media_id) byParent.set(p.ig_media_id, p.id)
    if (p.fb_post_id) byParent.set(p.fb_post_id, p.id)
  }
  const tally = (ids: Array<string | undefined>) => {
    const m = new Map<string, number>()
    for (const id of ids) if (id) m.set(id, (m.get(id) ?? 0) + 1)
    return m
  }
  const comments = tally(commentParents.map((parent) => byParent.get(parent)))
  const forms = tally(formPosts)
  const seen = new Map<string, number>()
  for (const v of visits) seen.set(v.post_id, (seen.get(v.post_id) ?? 0) + Math.max(0, Number(v.visits) || 0))
  return posts.map((p) => {
    const c = comments.get(p.id) ?? 0, f = forms.get(p.id) ?? 0
    return {
      id: p.id, label: captionStart(p.caption) || p.video_id || "No caption", publishedAt: p.published_at,
      comments: c, visits: seen.get(p.id) ?? 0, forms: f, rate: c >= MIN_COMMENTS_FOR_RATE ? f / c : null,
    }
  }).filter((r) => r.comments || r.visits || r.forms)
    .sort((a, b) => b.forms - a.forms || b.comments - a.comments || (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
}

export function rateLabel(row: Pick<VideoLeadRow, "rate">): string {
  if (row.rate == null) return "too few to say"
  const pct = row.rate * 100
  return `${pct > 0 && pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`
}
