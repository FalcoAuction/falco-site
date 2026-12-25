"use client"

import { useEffect } from "react"
import { VIDEO_CODE_STORAGE_KEY, parseVideoCode } from "@/lib/video-leads"

/**
 * On the pages a video's comment reply points to (falco.llc/guides?v=3fa9c2).
 * Without ?v= it does nothing at all. With a well-formed code it:
 *   1. keeps the six-character code in sessionStorage, which this tab alone
 *      can read and which the browser clears when the tab closes, so a form
 *      the visitor later chooses to submit can say which video they came from;
 *   2. tells our own server once that the video's link was opened, so the
 *      video's daily visit count goes up by one. Only the code is sent.
 * No cookie, no third party, and the code names a post, not a person.
 */
export default function VideoVisit() {
  useEffect(() => {
    try {
      const code = parseVideoCode(new URLSearchParams(window.location.search).get("v"))
      if (!code) return
      // A reload or a step back to this page is the same visit.
      if (window.sessionStorage.getItem(VIDEO_CODE_STORAGE_KEY) === code) return
      window.sessionStorage.setItem(VIDEO_CODE_STORAGE_KEY, code)
      void fetch("/api/social/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: code }), keepalive: true }).catch(() => null)
    } catch { /* storage blocked or private mode: the page works as it always did */ }
  }, [])
  return null
}
