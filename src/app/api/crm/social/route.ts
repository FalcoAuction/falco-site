// POST /api/crm/social: everything the /crm/social page does.
//   { action: "upload_url", contentType }                 signed URL to upload one JPEG or MP4/MOV
//   { action: "create", path, mediaType, caption, ... }   queue a post
//   { action: "publish_now", id }                         publish a queued post right away
//   { action: "cancel", id }                              cancel a queued or failed post
//   { action: "reply", id, body }                         send a reply to a comment or DM
//   { action: "ignore", id }                              close a comment or DM without replying
//
// Auth: CRM admin session.

import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { metaConfig } from "@/lib/meta"
import { MAX_CAPTION, SOCIAL_BUCKET, type SocialPost, cleanCopy, publishPost, sendReply } from "@/lib/social"

export const dynamic = "force-dynamic"
export const maxDuration = 120

const TYPES: Record<string, { ext: string; mediaType: "image" | "video" }> = {
  "image/jpeg": { ext: "jpg", mediaType: "image" },
  "video/mp4": { ext: "mp4", mediaType: "video" },
  "video/quicktime": { ext: "mov", mediaType: "video" },
}
const PATH = /^[0-9a-f-]{36}\.(jpg|mp4|mov)$/
const UUID = /^[0-9a-f-]{36}$/i
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return bad("Not authenticated.", 401)
  if (!supabaseAdmin) return bad("Database unavailable.", 503)
  const db = supabaseAdmin
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return bad("Invalid JSON.") }
  const action = String(b.action ?? "")
  const id = typeof b.id === "string" && UUID.test(b.id) ? b.id : ""

  if (action === "upload_url") {
    const type = TYPES[String(b.contentType ?? "")]
    if (!type) return bad("Use a JPEG image or an MP4 or MOV video. Instagram does not accept PNG.")
    const path = `${randomUUID()}.${type.ext}`
    const { data, error } = await db.storage.from(SOCIAL_BUCKET).createSignedUploadUrl(path)
    if (error || !data) return bad("Could not start the upload. Has the social migration been applied?", 503)
    return NextResponse.json({ ok: true, path, signedUrl: data.signedUrl, mediaType: type.mediaType })
  }

  if (action === "create") {
    const path = String(b.path ?? "")
    if (!PATH.test(path)) return bad("Upload the media first.")
    const mediaType = path.endsWith(".jpg") ? "image" : "video"
    const caption = cleanCopy(String(b.caption ?? "")).slice(0, MAX_CAPTION)
    const toInstagram = b.toInstagram !== false, toFacebook = b.toFacebook !== false
    if (!toInstagram && !toFacebook) return bad("Pick at least one place to post.")
    const when = b.scheduledAt ? new Date(String(b.scheduledAt)) : new Date()
    if (Number.isNaN(when.getTime())) return bad("That date is not valid.")
    const mediaUrl = db.storage.from(SOCIAL_BUCKET).getPublicUrl(path).data.publicUrl
    const { error } = await db.from("social_posts").insert({
      media_type: mediaType, media_url: mediaUrl, storage_path: path, caption, to_instagram: toInstagram, to_facebook: toFacebook,
      is_ai_generated: b.aiGenerated === true, ig_trial: b.trial === true && mediaType === "video" && toInstagram, scheduled_at: when.toISOString(),
    })
    if (error) return bad("Could not queue the post.", 503)
    return NextResponse.json({ ok: true })
  }

  if (!id) return bad("Not found.", 404)

  if (action === "publish_now") {
    const cfg = metaConfig()
    if (!cfg) return bad("Meta is not connected yet.", 503)
    const { data } = await db.from("social_posts").select("*").eq("id", id).maybeSingle()
    const row = data as SocialPost | null
    if (!row || !["scheduled", "publishing", "failed"].includes(row.status)) return bad("That post is not waiting to publish.", 409)
    if (row.status === "failed") {
      const reset = await db.from("social_posts").update({ status: "scheduled", attempts: 0, updated_at: new Date().toISOString() }).eq("id", id).eq("status", "failed").select("*")
      if (!reset.data?.length) return bad("That post is not waiting to publish.", 409)
      Object.assign(row, reset.data[0])
    }
    const result = await publishPost(cfg, row, 75_000)
    if (result === "published") return NextResponse.json({ ok: true, message: "Published." })
    if (result === "skipped") return bad("Another run is already publishing this post.", 409)
    const after = await db.from("social_posts").select("error").eq("id", id).maybeSingle()
    const error = (after.data as { error: string | null } | null)?.error
    return error ? bad(error, 502) : NextResponse.json({ ok: true, message: "Instagram is still processing the video. It will publish on the next run." })
  }

  if (action === "cancel") {
    const { data } = await db.from("social_posts").update({ status: "canceled", updated_at: new Date().toISOString() })
      .eq("id", id).in("status", ["scheduled", "failed"]).is("ig_media_id", null).is("fb_post_id", null).select("storage_path")
    if (!data?.length) return bad("That post cannot be canceled. It may be partly published already.", 409)
    const path = (data[0] as { storage_path: string | null }).storage_path
    if (path) await db.storage.from(SOCIAL_BUCKET).remove([path]).catch(() => null)
    return NextResponse.json({ ok: true })
  }

  if (action === "reply") {
    const result = await sendReply(id, String(b.body ?? ""))
    return result.ok ? NextResponse.json({ ok: true }) : bad(result.error, result.status)
  }

  if (action === "ignore") {
    const { data } = await db.from("social_interactions").update({ status: "ignored", updated_at: new Date().toISOString() })
      .eq("id", id).in("status", ["new", "needs_review", "failed"]).select("id")
    return data?.length ? NextResponse.json({ ok: true }) : bad("Already handled.", 409)
  }

  return bad("Unknown action.")
}
