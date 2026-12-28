// Social: the FALCO Instagram account and Facebook Page in one place.
// Up front: what posts next and what already went out, each with its video.
// Behind All details: comments and DMs waiting on Patrick, the composer, the
// growth report, the connection and the numbers. Publishing, replies and
// uploads go through /api/crm/social; the schedule runs from /api/cron/social.
//
// Where each video plays from:
//   Up next  the uploaded file in the public social-media bucket (media_url).
//   Posted   that file is deleted once a post is out everywhere, so the video
//            and cover come from Meta (Instagram first, Facebook for posts that
//            only went to Facebook), read fresh on each load because Meta's
//            file URLs expire.

import { requireCrmSession } from "@/lib/crm-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { type MediaLink, checkConnection, fbMediaLinks, igMediaLinks, metaConfig, metaMissingEnv } from "@/lib/meta"
import type { SocialInteraction, SocialPost } from "@/lib/social"
import { PostActions, PostComposer, ReplyActions } from "@/app/crm/social-client"
import { Head } from "@/app/crm/ui"
import { latestGrowth } from "@/lib/social-growth"
import { Suspense } from "react"
import { VideoLeads } from "@/app/crm/video-leads"

export const dynamic = "force-dynamic"

const TZ = "America/Chicago"
const when = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT"
  : ""
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }) + " CT"
const dayKey = (d: Date) => d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" })
type MetricRow = { subject: string; platform: "instagram" | "facebook"; day: string; data: Record<string, number> }
const n = (v: number | undefined) => (v == null ? "" : v.toLocaleString("en-US"))
const where = (p: SocialPost) => [p.to_instagram ? (p.ig_trial ? "Instagram trial reel" : "Instagram") : "", p.to_facebook ? "Facebook" : ""].filter(Boolean).join(" + ")
const UP_NEXT = 60, POSTED = 12

/** The video if there is a file to play, else the platform's embed, else the cover with a link. */
function Media({ video, image, link, label }: { video: string | null; image: string | null; link: string | null; label: string }) {
  if (video) return <video className="social-media" controls playsInline preload="none" poster={image ?? undefined} src={video} aria-label={label} />
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element
    const img = <img className="social-media" src={image} alt={label} loading="lazy" />
    return link ? <a className="social-media-link" href={link} target="_blank" rel="noreferrer">{img}<span className="pill">{link.includes("facebook.com") ? "Watch on Facebook" : "Watch on Instagram"}</span></a> : img
  }
  if (link?.startsWith("https://www.instagram.com/")) {
    return <iframe className="social-media" src={`${link.replace(/\/?$/, "/")}embed`} loading="lazy" title={label} allow="encrypted-media" />
  }
  return <div className="social-media social-media-none">No preview</div>
}

export default async function SocialPage() {
  await requireCrmSession()
  const cfg = metaConfig()
  const missing = metaMissingEnv()
  const db = supabaseAdmin
  const [conn, queueRes, upRes, postedRes, metricsRes, growth] = await Promise.all([
    cfg ? checkConnection(cfg).catch(() => null) : null,
    db ? db.from("social_interactions").select("*").in("status", ["new", "needs_review", "failed"]).order("received_at", { ascending: false }).limit(50) : null,
    db ? db.from("social_posts").select("*").in("status", ["scheduled", "publishing", "failed"]).order("scheduled_at", { ascending: true }).limit(UP_NEXT) : null,
    db ? db.from("social_posts").select("*").eq("status", "published").order("published_at", { ascending: false }).limit(POSTED) : null,
    db ? db.from("social_metrics").select("subject,platform,day,data").order("day", { ascending: false }).limit(400) : null,
    latestGrowth().catch(() => null),
  ])
  const notMigrated = !!(upRes?.error || postedRes?.error || queueRes?.error)
  const queue = (queueRes?.data ?? []) as SocialInteraction[]
  const upNext = (upRes?.data ?? []) as SocialPost[]
  const posted = (postedRes?.data ?? []) as SocialPost[]
  // Rows come newest day first, so the first one seen per subject and platform is the latest.
  const latest = new Map<string, Record<string, number>>()
  for (const m of (metricsRes?.data ?? []) as MetricRow[]) {
    const key = `${m.subject}|${m.platform}`
    if (!latest.has(key)) latest.set(key, m.data)
  }
  const igAcct = latest.get("account|instagram"), fbAcct = latest.get("account|facebook")
  const autoOn = process.env.SOCIAL_AUTO_REPLY === "1"

  // Live links and playable files for what already posted.
  const none = new Map<string, MediaLink>()
  const fbOnly = posted.filter((p) => p.fb_post_id && !p.ig_media_id)
  const [igLinks, fbVideoLinks, fbPostLinks] = cfg ? await Promise.all([
    igMediaLinks(cfg, posted.flatMap((p) => p.ig_media_id ? [p.ig_media_id] : [])).catch(() => none),
    fbMediaLinks(cfg, fbOnly.filter((p) => p.media_type === "video").map((p) => p.fb_post_id!), "video").catch(() => none),
    fbMediaLinks(cfg, fbOnly.filter((p) => p.media_type === "image").map((p) => p.fb_post_id!), "post").catch(() => none),
  ]) : [none, none, none]
  const igProfile = conn?.instagram.ok && conn.instagram.name ? `https://www.instagram.com/${conn.instagram.name}/` : null

  // Up next, grouped by day in Central time.
  const nowMs = new Date().getTime()
  const today = dayKey(new Date(nowMs)), tomorrow = dayKey(new Date(nowMs + 86400000))
  const days: Array<{ label: string; posts: SocialPost[] }> = []
  for (const p of upNext) {
    const key = dayKey(new Date(p.scheduled_at))
    const label = key === today ? `Today, ${key}` : key === tomorrow ? `Tomorrow, ${key}` : key
    const last = days[days.length - 1]
    if (last?.label === label) last.posts.push(p)
    else days.push({ label, posts: [p] })
  }
  const next = upNext.find((p) => p.status !== "failed")
  const sub = [
    next ? `Next post ${dayKey(new Date(next.scheduled_at)) === today ? "today" : dayKey(new Date(next.scheduled_at))} at ${clock(next.scheduled_at)}` : "Nothing scheduled",
    queue.length ? `${queue.length} comment${queue.length === 1 ? "" : "s"} or message${queue.length === 1 ? "" : "s"} waiting` : "",
  ].filter(Boolean).join(" · ")

  return (
    <>
      <Head title="Social" sub={sub} />
      <div className="crm-body crm-narrow" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {notMigrated ? <div className="crm-error">The social tables are not in the database yet. Apply migration 20261208000100_social.sql.</div> : null}
        {!cfg ? <div className="crm-note">Meta is not connected, so nothing will post. What is missing is under All details.</div> : null}

        <div className="crm-section-label" style={{ marginBottom: 0 }}>Up next</div>
        {upNext.length === 0 ? <section className="crm-card"><div className="crm-empty">Nothing scheduled. Add a post under All details.</div></section> : null}
        {days.map((d) => (
          <div key={d.label} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="social-day">{d.label}</div>
            {d.posts.map((p) => {
              const due = p.status === "scheduled" && new Date(p.scheduled_at).getTime() <= nowMs
              return (
                <article key={p.id} className="crm-card social-item">
                  <Media video={p.media_type === "video" ? p.media_url : null} image={p.media_type === "image" ? p.media_url : null} link={null} label={p.video_id || "Queued post"} />
                  <div className="social-info">
                    <div className="social-time">
                      {clock(p.scheduled_at)}
                      {p.status === "failed" ? <span className="pill red">failed</span> : null}
                      {p.status === "publishing" ? <span className="pill amber">posting now</span> : null}
                      {due ? <span className="pill">goes out on the next run</span> : null}
                    </div>
                    <div className="crm-faint" style={{ fontSize: 12.5 }}>{where(p)}</div>
                    <div className="social-caption">{p.caption || <span className="crm-faint">No caption</span>}</div>
                    {p.error ? <div style={{ color: "var(--red)", fontSize: 12.5 }}>{p.error}</div> : null}
                    <PostActions id={p.id} canPublish canCancel={p.status !== "publishing" && !p.ig_media_id && !p.fb_post_id} />
                  </div>
                </article>
              )
            })}
          </div>
        ))}
        {upNext.length === UP_NEXT ? <div className="crm-faint" style={{ fontSize: 12 }}>Showing the next {UP_NEXT}.</div> : null}

        <div className="crm-section-label" style={{ marginBottom: 0, marginTop: 8 }}>Posted</div>
        {posted.length === 0 ? <section className="crm-card"><div className="crm-empty">Nothing posted yet.</div></section> : null}
        {posted.map((p) => {
          const ig = p.ig_media_id ? igLinks.get(p.ig_media_id) : undefined
          const fbLink = p.fb_post_id ? (fbVideoLinks.get(p.fb_post_id) ?? fbPostLinks.get(p.fb_post_id)) : undefined
          const shown = ig ?? fbLink
          const igUrl = ig?.permalink ?? (p.ig_media_id ? igProfile : null)
          const fbUrl = fbLink?.permalink ?? (p.fb_post_id ? `https://www.facebook.com/${p.fb_post_id}` : null)
          const igM = latest.get(`post:${p.id}|instagram`), fbM = latest.get(`post:${p.id}|facebook`)
          const stats = [igM?.views != null ? `${n(igM.views)} views` : "", igM?.likes != null ? `${n(igM.likes)} likes` : "", !igM && fbM?.likes != null ? `${n(fbM.likes)} Facebook likes` : ""].filter(Boolean).join(" · ")
          return (
            <article key={p.id} className="crm-card social-item">
              <Media video={shown?.videoUrl ?? null} image={shown?.imageUrl ?? null} link={shown?.permalink ?? igUrl ?? fbUrl} label={p.video_id || "Posted video"} />
              <div className="social-info">
                <div className="social-time">{when(p.published_at)}</div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 12.5 }}>
                  {igUrl ? <a href={igUrl} target="_blank" rel="noreferrer">{p.ig_trial ? "Instagram trial reel" : "Instagram"}</a> : null}
                  {fbUrl ? <a href={fbUrl} target="_blank" rel="noreferrer">Facebook</a> : null}
                  {stats ? <span className="crm-faint">{stats}</span> : null}
                </div>
                <div className="social-caption">{p.caption || <span className="crm-faint">No caption</span>}</div>
              </div>
            </article>
          )
        })}

        <details className="crm-more" style={{ marginTop: 8 }}>
          <summary>All details{queue.length ? ` (${queue.length} waiting on you)` : ""}</summary>
          <div className="crm-more-body">
            <div>
              <div className="crm-section-label">Comments and messages</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {queue.length === 0 ? <section className="crm-card"><div className="crm-empty">No comments or messages waiting.</div></section> : null}
                {queue.map((q) => (
                  <section key={q.id} className="crm-card">
                    <div className="crm-card-head">
                      <h2 style={{ fontSize: 14 }}>{q.from_name || (q.kind === "dm" ? "Direct message" : "Comment")}</h2>
                      <span className="pill">{q.platform === "instagram" ? "Instagram" : "Facebook"} {q.kind === "dm" ? "DM" : "comment"}</span>
                      {q.status === "failed" ? <span className="pill red">send failed</span> : null}
                      <span className="spacer" />
                      <span className="crm-faint" style={{ fontSize: 12 }}>{when(q.received_at)}</span>
                    </div>
                    <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ whiteSpace: "pre-wrap", padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8 }}>{q.body}</div>
                      {q.triage === "auto_ack" ? <div className="crm-faint">They already got the automatic acknowledgment.</div> : null}
                      {q.error ? <div className="crm-faint" style={{ color: "var(--red)" }}>{q.error}</div> : null}
                      <ReplyActions id={q.id} draft={q.draft_reply || ""} isDm={q.kind === "dm"} />
                    </div>
                  </section>
                ))}
              </div>
            </div>

            <div>
              <div className="crm-section-label">New post</div>
              <section className="crm-card"><div className="crm-card-body"><PostComposer /></div></section>
            </div>

            <div>
              <div className="crm-section-label">Today&apos;s plan</div>
              <section className="crm-card">
                <div className="crm-card-head">
                  <h2 style={{ fontSize: 14 }}>{growth ? `Growth report, ${growth.day}` : "Growth report"}</h2>
                  <span className="spacer" />
                  {growth ? <span className="crm-faint" style={{ fontSize: 12 }}>{growth.report.scored} videos scored · {growth.report.daysAhead} days queued</span> : null}
                </div>
                <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {!growth ? <div className="crm-faint">No report yet. It runs daily at 5am Central (/api/cron/social-growth).</div> : (
                    <>
                      <div>
                        {growth.report.reorder.moved
                          ? `Reordered ${growth.report.reorder.moved} of ${growth.report.reorder.movable} queued posts so the likeliest winners go first.`
                          : "Queue order held: no post had a clear edge yet."}
                        {growth.report.next.leanInto.length ? ` Leaning into ${growth.report.next.leanInto.join(", ")}.` : ""}
                      </div>
                      {growth.report.top.length ? (
                        <div className="crm-faint">Top so far: {growth.report.top.slice(0, 3).map((t) => `${t.video} (${t.views} views)`).join(" · ")}</div>
                      ) : null}
                      <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>Suggested videos</div>
                      {growth.suggestions
                        ? <div style={{ whiteSpace: "pre-wrap", padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8 }}>{growth.suggestions}</div>
                        : <div className="crm-faint">Not written yet. The Claude routine adds them after the report runs.</div>}
                    </>
                  )}
                </div>
              </section>
            </div>

            <Suspense fallback={null}><VideoLeads /></Suspense>

            <div>
              <div className="crm-section-label">Connection</div>
              <section className="crm-card">
                <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {missing.length ? <div>Not connected. Missing in Vercel: <span className="crm-faint">{missing.join(", ")}</span></div> : null}
                  {conn ? (
                    <>
                      <div>Instagram: {conn.instagram.ok ? <><span className="pill green">connected</span> @{conn.instagram.name}{igAcct ? ` · ${n(igAcct.followers)} followers` : ""}</> : <><span className="pill red">error</span> {conn.instagram.error}</>}</div>
                      <div>Facebook: {conn.facebook.ok ? <><span className="pill green">connected</span> {conn.facebook.name}{fbAcct ? ` · ${n(fbAcct.followers)} followers` : ""}</> : <><span className="pill red">error</span> {conn.facebook.error}</>}</div>
                    </>
                  ) : null}
                  <div className="crm-faint">Automatic thank-you replies are {autoOn ? "on" : "off"} (SOCIAL_AUTO_REPLY). Only fixed thank-you text is ever sent automatically. Everything else waits here.</div>
                </div>
              </section>
            </div>

            {posted.length ? (
              <div>
                <div className="crm-section-label">Numbers per post</div>
                <section className="crm-card">
                  <ul className="crm-list">
                    {posted.map((p) => {
                      const ig = latest.get(`post:${p.id}|instagram`), fb = latest.get(`post:${p.id}|facebook`)
                      return (
                        <li key={p.id}><div className="row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                          <div style={{ fontWeight: 500 }}>{when(p.published_at)}{p.video_id ? <span className="crm-faint"> · {p.video_id}</span> : null}</div>
                          {ig ? <div className="crm-faint">Instagram: {n(ig.views)} views · {n(ig.reach)} reach · {n(ig.likes)} likes · {n(ig.comments)} comments · {n(ig.shares)} shares · {n(ig.saved)} saves</div> : null}
                          {fb ? <div className="crm-faint">Facebook: {n(fb.likes)} likes · {n(fb.comments)} comments · {n(fb.shares)} shares</div> : null}
                          {!ig && !fb ? <div className="crm-faint">No numbers yet.</div> : null}
                        </div></li>
                      )
                    })}
                  </ul>
                </section>
              </div>
            ) : null}

            <p className="crm-faint" style={{ margin: 0 }}>Queued posts go out on the next scheduled run after their time (seven runs a day, 8am to 8pm Central). Each morning the growth report may reorder them. Use Publish now for an exact time. Numbers refresh on each run and can lag Meta by up to 48 hours. Posted videos play from Instagram or Facebook because the uploaded file is removed once a post is out.</p>
          </div>
        </details>
      </div>
    </>
  )
}
