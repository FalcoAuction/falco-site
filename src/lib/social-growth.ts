// Daily growth loop for the social videos (Patrick, 12/10): the metrics decide
// what posts next and in what order, and a Claude routine suggests the next
// videos to make from the same report.
//
// 1. Scores every tagged post published in the last 30 days, 24h or older,
//    with views: reach to new people first (views), then shares, saves and
//    comments per reach.
// 2. Ranks each style tag (format, topic, audience, hook style, length, voice).
// 3. Reorders the queued posts more than 90 minutes out: each post's
//    prediction is the average of its tags' scores, each shrunk toward zero by
//    a 3-post prior. A post only jumps ahead on a 0.1 edge, so thin data holds
//    the order. Never the same format back to back or two hook versions of
//    one concept on one day. Pinned (time set by hand) and untagged posts stay.
// 4. Saves the report to social_growth_reports for /crm/social and the routine.
//
// Tags come from falco-shorts (scripts/tags.mjs) when a video is queued. The
// same logic runs locally in falco-shorts/scripts/performance.mjs and
// reorder-queue.mjs; keep them in step.
// Queries stay small (the database is on the Nano tier): at most a few
// hundred rows each, all by indexed keys.
import "server-only"
import { supabaseAdmin } from "@/lib/supabase-admin"

export type VideoTags = {
  family: string; topics: string[]; audience: string; hookStyle: string; length: string; voice: string
  concept: string; hook?: string; seconds?: number | null; pinned?: boolean
}
type Attr = "family" | "topics" | "audience" | "hookStyle" | "length" | "voice"
const ATTRS: Attr[] = ["family", "topics", "audience", "hookStyle", "length", "voice"]
export const FAMILIES = ["story", "journey", "equity-crush", "local-market", "agents", "myth", "routing", "comparison", "falco-explainer", "auction-101", "guide"]
const PER_DAY = 7
const MIN_AGE_H = 24
const PRIOR = 3

type Ranking = { group: string; n: number; mean: number; confident: boolean }
export type QueueLine = { id: string; at: string; from: string; video: string; family: string; predicted: number | null; pinned: boolean }
export type GrowthReport = {
  generatedAt: string; day: string; posts: number; scored: number; queueAhead: number; daysAhead: number
  followers: { day: string; followers: number }[]
  top: { video: string; family: string; growth: number; views: number; shares: number; saves: number; comments: number; hook: string }[]
  rankings: Record<Attr, Ranking[]>
  abWinners: { concept: string; winner: string; hook: string; beat: string[] }[]
  next: { size: number; mix: Record<string, number>; leanInto: string[]; pause: string[]; bestHookStyle: string | null; bestLength: string | null }
  reorder: { moved: number; movable: number; fixed: number; applied: boolean; order: QueueLine[] }
  watchTimeCollected: boolean
}

const centralDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" })
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
const round = (x: number) => Math.round(x * 1000) / 1000

export async function runGrowth(opts: { apply?: boolean } = {}): Promise<GrowthReport> {
  const db = supabaseAdmin
  if (!db) throw new Error("Database unavailable.")
  const apply = opts.apply !== false
  const nowMs = Date.now()
  const day = centralDay(new Date().toISOString())

  // ---------------------------------------------------------------- posts and numbers
  const since = new Date(nowMs - 30 * 86400000).toISOString()
  const { data: pub, error: pubErr } = await db.from("social_posts").select("id,video_id,video_tags,published_at")
    .eq("status", "published").gte("published_at", since).not("video_tags", "is", null)
    .order("published_at", { ascending: false }).limit(250)
  if (pubErr) throw new Error(pubErr.message)
  const posts = (pub ?? []) as { id: string; video_id: string; video_tags: VideoTags; published_at: string }[]

  // Metrics are cumulative daily snapshots, refreshed on every publishing run,
  // so the last few days hold each recent post's latest numbers.
  const latest = new Map<string, Record<string, number>>()
  const subjects = posts.map((p) => `post:${p.id}`)
  for (let i = 0; i < subjects.length; i += 80) {
    const { data } = await db.from("social_metrics").select("subject,platform,day,data")
      .in("subject", subjects.slice(i, i + 80)).gte("day", centralDay(new Date(nowMs - 3 * 86400000).toISOString()))
      .order("day", { ascending: false }).limit(1000)
    for (const m of (data ?? []) as { subject: string; platform: string; data: Record<string, number> }[]) {
      const key = `${m.subject}|${m.platform}`
      if (!latest.has(key)) latest.set(key, m.data)
    }
  }
  const { data: fol } = await db.from("social_metrics").select("day,data").eq("subject", "account").eq("platform", "instagram")
    .order("day", { ascending: false }).limit(2)
  const followers = ((fol ?? []) as { day: string; data: Record<string, number> }[]).map((f) => ({ day: f.day, followers: Number(f.data?.followers ?? 0) }))

  // ---------------------------------------------------------------- scores
  type Scored = { id: string; video: string; t: VideoTags; views: number; shares: number; saves: number; comments: number; logViews: number; shareRate: number; saveRate: number; commentRate: number; watchRatio: number | null; growth: number }
  const scored: Scored[] = []
  for (const p of posts) {
    const ig = latest.get(`post:${p.id}|instagram`) ?? {}
    const fb = latest.get(`post:${p.id}|facebook`) ?? {}
    const ageH = (nowMs - Date.parse(p.published_at)) / 3600000
    const views = (ig.views ?? 0) + (fb.views ?? 0)
    if (ageH < MIN_AGE_H || views <= 0) continue
    const reach = Math.max(1, ig.reach ?? 0)
    const shares = (ig.shares ?? 0) + (fb.shares ?? 0), saves = ig.saved ?? 0, comments = (ig.comments ?? 0) + (fb.comments ?? 0)
    const watch = ig.ig_reels_avg_watch_time
    scored.push({
      id: p.id, video: p.video_id, t: p.video_tags, views, shares, saves, comments,
      logViews: Math.log1p(views), shareRate: shares / reach, saveRate: saves / reach, commentRate: comments / reach,
      watchRatio: watch != null && p.video_tags.seconds ? watch / 1000 / p.video_tags.seconds : null, growth: 0,
    })
  }
  const z = (pick: (s: Scored) => number | null) => {
    const xs = scored.map(pick).filter((x): x is number => x != null)
    const m = mean(xs)
    const sd = Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1
    return (x: number | null) => (x == null ? 0 : (x - m) / sd)
  }
  const zV = z((s) => s.logViews), zS = z((s) => s.shareRate), zSv = z((s) => s.saveRate), zC = z((s) => s.commentRate), zW = z((s) => s.watchRatio)
  const hasWatch = scored.some((s) => s.watchRatio != null)
  for (const s of scored) {
    s.growth = round(0.45 * zV(s.logViews) + 0.25 * zS(s.shareRate) + 0.15 * zSv(s.saveRate) + 0.15 * zC(s.commentRate) + (hasWatch ? 0.3 * zW(s.watchRatio) : 0))
  }

  const rank = (attr: Attr): Ranking[] => {
    const groups = new Map<string, number[]>()
    for (const s of scored) {
      const v = s.t[attr]
      for (const g of Array.isArray(v) ? v : [v]) {
        if (g == null) continue
        if (!groups.has(g)) groups.set(g, [])
        groups.get(g)!.push(s.growth)
      }
    }
    return [...groups.entries()].map(([group, xs]) => ({ group, n: xs.length, mean: round(mean(xs)), confident: xs.length >= 3 }))
      .sort((a, b) => b.mean - a.mean)
  }
  const rankings = Object.fromEntries(ATTRS.map((a) => [a, rank(a)])) as Record<Attr, Ranking[]>

  const abWinners: GrowthReport["abWinners"] = []
  for (const concept of new Set(scored.map((s) => s.t.concept))) {
    const vs = scored.filter((s) => s.t.concept === concept).sort((a, b) => b.growth - a.growth)
    if (vs.length < 2) continue
    abWinners.push({ concept, winner: vs[0].video, hook: vs[0].t.hook ?? "", beat: vs.slice(1).map((v) => v.t.hook ?? v.video) })
  }

  // Next batch mix, same as performance.mjs: shrunk family scores, a fifth of
  // the batch to formats with under 3 posts, the rest by softmax.
  const fam = new Map(rankings.family.map((r) => [r.group, r]))
  const shrunk = FAMILIES.map((f) => { const r = fam.get(f); return { family: f, n: r?.n ?? 0, score: r ? (r.mean * r.n) / (r.n + 2) : 0 } })
    .sort((a, b) => b.score - a.score)
  const pause = shrunk.filter((s) => s.n >= 3 && (fam.get(s.family)?.mean ?? 0) < -0.5).map((s) => s.family)
  const live = shrunk.filter((s) => !pause.includes(s.family))
  const mix: Record<string, number> = Object.fromEntries(live.map((s) => [s.family, 0]))
  const exploreCap = scored.length ? Math.max(1, Math.round(PER_DAY * 0.2)) : PER_DAY
  live.filter((s) => s.n < 3).slice(0, exploreCap).forEach((s) => { mix[s.family] += 1 })
  let left = PER_DAY - Object.values(mix).reduce((a, b) => a + b, 0)
  if (left > 0) {
    const w = live.map((s) => Math.exp(s.score * 1.5)), total = w.reduce((a, b) => a + b, 0)
    const share = live.map((s, i) => ({ family: s.family, exact: (left * w[i]) / total }))
    share.forEach((s) => { mix[s.family] += Math.floor(s.exact) })
    left -= share.reduce((a, s) => a + Math.floor(s.exact), 0)
    share.sort((a, b) => (b.exact % 1) - (a.exact % 1)).slice(0, left).forEach((s) => { mix[s.family] += 1 })
  }
  for (const k of Object.keys(mix)) if (!mix[k]) delete mix[k]

  // ---------------------------------------------------------------- reorder
  const { data: q, error: qErr } = await db.from("social_posts").select("id,scheduled_at,video_id,video_tags")
    .eq("status", "scheduled").order("scheduled_at", { ascending: true }).limit(300)
  if (qErr) throw new Error(qErr.message)
  const queued = (q ?? []) as { id: string; scheduled_at: string; video_id: string | null; video_tags: VideoTags | null }[]
  const cutoff = nowMs + 90 * 60000
  const shrink = new Map(ATTRS.map((a) => [a, new Map(rankings[a].map((g) => [g.group, (g.mean * g.n) / (g.n + PRIOR)]))]))
  const sc = (a: Attr, k: string) => shrink.get(a)?.get(k) ?? 0
  const predict = (t: VideoTags) => {
    const topics = t.topics?.length ? t.topics : ["auction-basics"]
    const topic = mean(topics.map((k) => sc("topics", k)))
    return round((sc("family", t.family) + topic + sc("hookStyle", t.hookStyle) + sc("length", t.length) + sc("voice", t.voice)) / 5)
  }
  type Item = { id: string; at: string; video: string; t: VideoTags | null; predicted: number | null }
  const fixed: Item[] = [], movable: Item[] = []
  for (const r of queued) {
    const at = new Date(r.scheduled_at).toISOString()
    const item: Item = { id: r.id, at, video: r.video_id ?? "(untagged)", t: r.video_tags, predicted: r.video_tags ? predict(r.video_tags) : null }
    if (Date.parse(at) <= cutoff || !r.video_tags || r.video_tags.pinned) fixed.push(item)
    else movable.push(item)
  }
  const step = (x: number | null) => Math.round((x ?? 0) * 10)
  const pool = [...movable].sort((a, b) => step(b.predicted) - step(a.predicted) || a.at.localeCompare(b.at))
  const slots = movable.map((m) => m.at).sort()
  const plan: (Item & { from: string })[] = []
  for (const at of slots) {
    const before = [...plan, ...fixed].filter((p) => p.at < at).sort((a, b) => a.at.localeCompare(b.at))
    const prev = before[before.length - 1]
    const sameDay = [...plan, ...fixed].filter((p) => p.t && centralDay(p.at) === centralDay(at)).map((p) => p.t!.concept)
    const i = pool.findIndex((m) => m.t!.family !== prev?.t?.family && !sameDay.includes(m.t!.concept))
    const [pick] = pool.splice(i < 0 ? 0 : i, 1)
    plan.push({ ...pick, from: pick.at, at })
  }
  const moved = plan.filter((p) => p.from !== p.at)
  let applied = false
  if (apply && moved.length) {
    for (const p of moved) {
      await db.from("social_posts").update({ scheduled_at: p.at, updated_at: new Date().toISOString() }).eq("id", p.id).eq("status", "scheduled")
    }
    applied = true
  }
  const order: QueueLine[] = [
    ...plan.map((p) => ({ id: p.id, at: p.at, from: p.from, video: p.video, family: p.t?.family ?? "", predicted: p.predicted, pinned: false })),
    ...fixed.map((f) => ({ id: f.id, at: f.at, from: f.at, video: f.video, family: f.t?.family ?? "", predicted: f.predicted, pinned: true })),
  ].sort((a, b) => a.at.localeCompare(b.at))

  const report: GrowthReport = {
    generatedAt: new Date().toISOString(), day, posts: posts.length, scored: scored.length,
    queueAhead: queued.length, daysAhead: round(queued.length / PER_DAY), followers,
    top: [...scored].sort((a, b) => b.growth - a.growth).slice(0, 5).map((s) => ({ video: s.video, family: s.t.family, growth: s.growth, views: s.views, shares: s.shares, saves: s.saves, comments: s.comments, hook: s.t.hook ?? "" })),
    rankings, abWinners,
    next: { size: PER_DAY, mix, leanInto: live.filter((s) => s.score > 0.1).slice(0, 3).map((s) => s.family), pause, bestHookStyle: rankings.hookStyle[0]?.group ?? null, bestLength: rankings.length[0]?.group ?? null },
    reorder: { moved: moved.length, movable: movable.length, fixed: fixed.length, applied, order },
    watchTimeCollected: hasWatch,
  }
  if (apply) {
    await db.from("social_growth_reports").upsert({ day, report, updated_at: new Date().toISOString() }, { onConflict: "day" })
  }
  return report
}

export type GrowthRow = { day: string; report: GrowthReport; suggestions: string | null; suggested_at: string | null }

export async function latestGrowth(): Promise<GrowthRow | null> {
  if (!supabaseAdmin) return null
  const { data } = await supabaseAdmin.from("social_growth_reports").select("day,report,suggestions,suggested_at")
    .order("day", { ascending: false }).limit(1).maybeSingle()
  return (data as GrowthRow | null) ?? null
}
