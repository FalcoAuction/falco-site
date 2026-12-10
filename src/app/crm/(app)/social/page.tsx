// Social: the FALCO Instagram account and Facebook Page in one place.
// Comments and DMs waiting on Patrick, the publishing queue, and the latest
// numbers per post. Publishing, replies and uploads go through
// /api/crm/social; the schedule runs from /api/cron/social.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { checkConnection, metaConfig, metaMissingEnv } from "@/lib/meta"
import type { SocialInteraction, SocialPost } from "@/lib/social"
import { PostActions, PostComposer, ReplyActions } from "@/app/crm/social-client"
import { Head } from "@/app/crm/ui"
import { latestGrowth } from "@/lib/social-growth"

export const dynamic = "force-dynamic"

const when = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT"
  : ""
const STATUS_PILL: Record<SocialPost["status"], string> = { scheduled: "pill blue", publishing: "pill amber", published: "pill green", failed: "pill red", canceled: "pill" }
type MetricRow = { subject: string; platform: "instagram" | "facebook"; day: string; data: Record<string, number> }
const n = (v: number | undefined) => (v == null ? "" : v.toLocaleString("en-US"))

export default async function SocialPage() {
  const cfg = metaConfig()
  const missing = metaMissingEnv()
  const db = supabaseAdmin
  const [conn, queueRes, postsRes, metricsRes, growth] = await Promise.all([
    cfg ? checkConnection(cfg).catch(() => null) : null,
    db ? db.from("social_interactions").select("*").in("status", ["new", "needs_review", "failed"]).order("received_at", { ascending: false }).limit(50) : null,
    db ? db.from("social_posts").select("*").neq("status", "canceled").order("scheduled_at", { ascending: false }).limit(40) : null,
    db ? db.from("social_metrics").select("subject,platform,day,data").order("day", { ascending: false }).limit(400) : null,
    latestGrowth().catch(() => null),
  ])
  const notMigrated = !!(postsRes?.error || queueRes?.error)
  const queue = (queueRes?.data ?? []) as SocialInteraction[]
  const posts = (postsRes?.data ?? []) as SocialPost[]
  // Rows come newest day first, so the first one seen per subject and platform is the latest.
  const latest = new Map<string, Record<string, number>>()
  for (const m of (metricsRes?.data ?? []) as MetricRow[]) {
    const key = `${m.subject}|${m.platform}`
    if (!latest.has(key)) latest.set(key, m.data)
  }
  const igAcct = latest.get("account|instagram"), fbAcct = latest.get("account|facebook")
  const autoOn = process.env.SOCIAL_AUTO_REPLY === "1"

  return (
    <>
      <Head title="Social" sub={queue.length ? `${queue.length} comment${queue.length === 1 ? "" : "s"} or message${queue.length === 1 ? "" : "s"} waiting` : "Nothing waiting on you"} />
      <div className="crm-body crm-narrow" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <section className="crm-card">
          <div className="crm-card-head"><h2 style={{ fontSize: 14 }}>Connection</h2></div>
          <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {notMigrated ? <div className="crm-error">The social tables are not in the database yet. Apply migration 20261208000100_social.sql.</div> : null}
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

        <div className="crm-section-label">Comments and messages</div>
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

        <div className="crm-section-label">New post</div>
        <section className="crm-card"><div className="crm-card-body"><PostComposer /></div></section>

        <div className="crm-section-label">Posts</div>
        {posts.length === 0 ? <section className="crm-card"><div className="crm-empty">No posts yet.</div></section> : null}
        {posts.map((p) => {
          const ig = latest.get(`post:${p.id}|instagram`), fb = latest.get(`post:${p.id}|facebook`)
          const open = p.status === "scheduled" || p.status === "publishing" || p.status === "failed"
          return (
            <section key={p.id} className="crm-card">
              <div className="crm-card-head">
                <span className={STATUS_PILL[p.status]}>{p.status}</span>
                <span className="pill">{p.media_type === "video" ? "Reel" : "Image"}</span>
                <span className="crm-faint" style={{ fontSize: 12 }}>{[p.to_instagram ? (p.ig_trial ? "Instagram trial reel" : "Instagram") : "", p.to_facebook ? "Facebook" : ""].filter(Boolean).join(" + ")}</span>
                <span className="spacer" />
                <span className="crm-faint" style={{ fontSize: 12 }}>{p.status === "published" ? `Posted ${when(p.published_at)}` : `Due ${when(p.scheduled_at)}`}</span>
              </div>
              <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ whiteSpace: "pre-wrap" }}>{p.caption || <span className="crm-faint">No caption</span>}</div>
                {p.error ? <div style={{ color: "var(--red)", fontSize: 12.5 }}>{p.error}</div> : null}
                {ig ? <div className="crm-faint">Instagram: {n(ig.views)} views · {n(ig.reach)} reach · {n(ig.likes)} likes · {n(ig.comments)} comments · {n(ig.shares)} shares · {n(ig.saved)} saves</div> : null}
                {fb ? <div className="crm-faint">Facebook: {n(fb.likes)} likes · {n(fb.comments)} comments · {n(fb.shares)} shares</div> : null}
                {open ? <PostActions id={p.id} canPublish canCancel={p.status !== "publishing" && !p.ig_media_id && !p.fb_post_id} /> : null}
              </div>
            </section>
          )
        })}
        <p className="crm-faint" style={{ margin: 0 }}>Queued posts go out on the next scheduled run after their time (seven runs a day, 8am to 8pm Central). Each morning the growth report may reorder them. Use Publish now for an exact time. Numbers refresh on each run and can lag Meta by up to 48 hours.</p>
      </div>
    </>
  )
}
