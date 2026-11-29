// GET /api/crm/calls/[id]/recording: stream a call recording to the CRM.
// The browser only ever sees this URL; Twilio's media URL and credentials
// stay on the server. Auth: CRM admin session.

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { fetchRecordingMedia, getCall } from "@/lib/crm-calls-server"

export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  const call = await getCall((await params).id)
  if (!call?.recording_sid) return NextResponse.json({ error: "No recording for this call." }, { status: 404 })
  if (call.recording_deleted_at) return NextResponse.json({ error: "The recording was deleted after the retention period." }, { status: 410 })
  const media = await fetchRecordingMedia(call.recording_sid, "mp3", false).catch(() => null)
  if (!media?.ok || !media.body) return NextResponse.json({ error: "Recording unavailable." }, { status: 502 })
  return new NextResponse(media.body, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "private, no-store",
      ...(media.headers.get("content-length") ? { "Content-Length": media.headers.get("content-length") as string } : {}),
    },
  })
}
