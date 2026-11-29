"use client"

import { usePathname } from "next/navigation"
import { useEffect } from "react"

/**
 * Site-wide scroll reveals. Every `.r` element starts hidden (falco-design.css,
 * once the inline script in layout.tsx has put `js` on <html>) and gets `.in`
 * when it scrolls into view, cascading within a [data-stagger] group.
 *
 * It runs on every route and watches for `.r` elements added later (a form's
 * next step, a chat answer), so nothing can be left hidden. The per-page
 * useReveals hooks still run; adding `.in` twice is harmless.
 */
export default function Reveals() {
  const pathname = usePathname()
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          const el = e.target as HTMLElement
          io.unobserve(el)
          const group = el.closest<HTMLElement>("[data-stagger]")
          let delay = 0
          if (group) {
            const step = Number(group.dataset.stagger || 0)
            delay = Array.from(group.querySelectorAll(".r")).indexOf(el) * step
          }
          window.setTimeout(() => el.classList.add("in"), delay)
        }
      },
      { threshold: 0, rootMargin: "0px 0px -8% 0px" }
    )
    const watch = (root: ParentNode) =>
      root.querySelectorAll<HTMLElement>(".r:not(.in)").forEach((el) => io.observe(el))
    watch(document)
    const mo = new MutationObserver((records) => {
      for (const rec of records) {
        // React can rewrite an element's className and drop `.in`; watch
        // it again so it comes straight back instead of staying hidden.
        if (rec.type === "attributes") {
          const el = rec.target as HTMLElement
          if (el.matches(".r:not(.in)")) io.observe(el)
          continue
        }
        rec.addedNodes.forEach((n) => {
          if (!(n instanceof HTMLElement)) return
          if (n.matches(".r:not(.in)")) io.observe(n)
          watch(n)
        })
      }
    })
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] })
    return () => {
      io.disconnect()
      mo.disconnect()
    }
  }, [pathname])
  return null
}
