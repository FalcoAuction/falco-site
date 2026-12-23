// /desk/open: where a private partner desk link lands.
//   GET   a small static page with a button. It reads nothing, changes
//         nothing and knows nothing about the link, so mail scanners and
//         link previews can open it freely.
//   POST  { token }  checks the link and sets the desk cookie.
// The secret is in the URL fragment, which the browser keeps to itself. This
// is a plain document, outside the site layout, so no analytics script ever
// runs on a page whose address holds the secret.

import { NextRequest, NextResponse } from "next/server"
import { guardPublicForm, isSameOriginRequest } from "@/lib/public-form-guard"
import { DESK_COOKIE, DESK_COOKIE_PATH, accessFromLink, deskSession } from "@/lib/partner-desk-server"

export const dynamic = "force-dynamic"
const PRIVATE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "same-origin" }

export function GET() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>FALCO partner desk</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f2f0;color:#0c0c0b;font:16px/1.5 Inter,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif}main{max-width:380px;margin:16px;padding:28px;background:#fff;border:1px solid rgba(12,12,11,.12);border-radius:14px}b{letter-spacing:.14em}h1{font-size:22px;font-weight:500;margin:14px 0 6px}p{margin:0 0 18px;color:#5d5c57}button{font:inherit;padding:10px 18px;border:0;border-radius:8px;background:#0c0c0b;color:#fff;cursor:pointer}button:disabled{opacity:.5}#m{margin:14px 0 0;color:#8d3f31}</style></head>
<body><main><b>FALCO</b><h1>Partner desk</h1><p>Leads routed to your firm, with the time left to answer each one.</p><button id="b" type="button">Open the desk</button><p id="m" role="alert"></p><noscript><p>This page needs JavaScript turned on.</p></noscript></main>
<script>(function(){var t=location.hash.slice(1),b=document.getElementById("b"),m=document.getElementById("m");
if(t)history.replaceState(null,"",location.pathname);else{b.disabled=true;m.textContent="This link is incomplete. Copy the whole link and open it again."}
b.onclick=function(){b.disabled=true;m.textContent="";fetch("/desk/open",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:t})}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){if(r.ok)location.replace("/desk");else{m.textContent=j.error||"Could not open the desk. Try again.";b.disabled=false}})}).catch(function(){m.textContent="Could not reach FALCO. Try again.";b.disabled=false})}})()</script></body></html>`
  // next.config.ts adds the content policy: nothing may load from another site here.
  return new NextResponse(html, { headers: { ...PRIVATE, "Content-Type": "text/html; charset=utf-8" } })
}

export async function POST(req: NextRequest) {
  const reply = (status: number, body: object) => NextResponse.json(body, { status, headers: PRIVATE })
  if (!isSameOriginRequest(req)) return reply(403, { error: "Forbidden." })
  const guard = await guardPublicForm(req, "partner-desk-open", { maxPerWindow: 20 })
  if (guard) return guard
  let body: unknown
  try { body = await req.json() } catch { return reply(400, { error: "Invalid request." }) }
  const r = await accessFromLink((body as { token?: unknown } | null)?.token)
  if (r.state === "unavailable") return reply(503, { error: "The desk is not available right now. Try again shortly." })
  if (r.state === "none") return reply(401, { error: "This link is not active. Ask Patrick for a new one." })
  const session = deskSession(r.access)
  const res = reply(200, { ok: true })
  res.cookies.set(DESK_COOKIE, session.value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: DESK_COOKIE_PATH, maxAge: session.maxAge })
  return res
}
