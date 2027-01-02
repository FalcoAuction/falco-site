"use client"

import { useEffect, useRef, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"

/**
 * Christmas season dressing for the public site: snow, a strand of lights
 * under the top bar, santa hats (rendered where the falcon and the FALCO
 * wordmark are, shown only while `html.xmas` is set) and footer touches.
 *
 * It turns itself on December 1 and off after January 1, so nothing has
 * to be removed in the new year. `?xmas=1` / `?xmas=0` force it for a
 * preview. It is mounted from Nav, so the CRM never gets it.
 *
 * Snow is movement. It still falls under reduced motion (Patrick asked
 * for it and his machine reports reduce), but slower, sparser and with no
 * sway, and the snowflake button turns it off for anyone; that choice is
 * remembered on this device.
 */

export function isChristmasSeason(d: Date): boolean {
  const m = d.getMonth() // 0 = January
  return m === 11 || (m === 0 && d.getDate() === 1)
}

function seasonActive(): boolean {
  const q = new URLSearchParams(window.location.search).get("xmas")
  if (q === "1") return true
  if (q === "0") return false
  return isChristmasSeason(new Date())
}

const noop = () => () => {}

const SNOW_KEY = "falco-snow-off"
const SNOW_EVENT = "falco-snow-pref"
function snowOff(): boolean {
  try {
    return window.localStorage.getItem(SNOW_KEY) === "1"
  } catch {
    return false
  }
}
function subscribeSnowPref(cb: () => void) {
  window.addEventListener(SNOW_EVENT, cb)
  window.addEventListener("storage", cb)
  return () => {
    window.removeEventListener(SNOW_EVENT, cb)
    window.removeEventListener("storage", cb)
  }
}
function setSnowOff(off: boolean) {
  try {
    if (off) window.localStorage.setItem(SNOW_KEY, "1")
    else window.localStorage.removeItem(SNOW_KEY)
  } catch {}
  window.dispatchEvent(new Event(SNOW_EVENT))
}

const REDUCE = "(prefers-reduced-motion: reduce)"
function subscribeReduce(cb: () => void) {
  const mq = window.matchMedia(REDUCE)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}

/** The santa hat. `back` draws it mirrored, tip hanging to the left, for
 *  the falcon, which faces right: the tip hangs behind its head. Drawn
 *  mirrored rather than flipped in CSS, so the tilt stays predictable. */
export function SantaHat({ className, back = false }: { className?: string; back?: boolean }) {
  return (
    <svg className={className} viewBox="0 0 64 52" aria-hidden="true" focusable="false">
      {back ? (
        <>
          <path d="M56 40 Q50 12 26 6 Q10 2 5 17 Q14 13 19 21 Q22 30 17 40 Z" fill="#c8202f" />
          <path d="M40 38 Q38 22 26 13" stroke="#a3131f" strokeWidth="2.2" fill="none" strokeLinecap="round" opacity=".55" />
          <rect x="12" y="35" width="50" height="13" rx="6.5" fill="#fbfaf7" />
          <circle cx="6" cy="19" r="6.5" fill="#fbfaf7" />
        </>
      ) : (
        <>
          <path d="M8 40 Q14 12 38 6 Q54 2 59 17 Q50 13 45 21 Q42 30 47 40 Z" fill="#c8202f" />
          <path d="M24 38 Q26 22 38 13" stroke="#a3131f" strokeWidth="2.2" fill="none" strokeLinecap="round" opacity=".55" />
          <rect x="2" y="35" width="50" height="13" rx="6.5" fill="#fbfaf7" />
          <circle cx="58" cy="19" r="6.5" fill="#fbfaf7" />
        </>
      )}
    </svg>
  )
}

function Lights() {
  return (
    <div className="xmas-lights" aria-hidden="true">
      {Array.from({ length: 52 }, (_, i) => (
        <span key={i} style={{ "--i": i } as React.CSSProperties}>
          <svg viewBox="0 0 40 26" focusable="false">
            <path className="w" d="M0 3 Q20 14 40 3" />
            <rect className="cap" x="17.4" y="8" width="5.2" height="4.2" rx="1" />
            <ellipse className="b" cx="20" cy="17" rx="4.3" ry="6.2" />
          </svg>
        </span>
      ))}
    </div>
  )
}

type Flake = { x: number; y: number; r: number; vy: number; sway: number; sw: number; o: number; star: boolean; spin: number }

function Snow({ gentle }: { gentle: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext("2d")
    if (!c || !ctx) return
    let w = 0
    let h = 0
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const resize = () => {
      w = window.innerWidth
      h = window.innerHeight
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
      c.style.width = `${w}px`
      c.style.height = `${h}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const spawn = (anywhere: boolean): Flake => ({
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : -8,
      r: 1.3 + Math.random() * 2.4,
      vy: (0.35 + Math.random() * 0.75) * (gentle ? 0.45 : 1),
      sway: Math.random() * Math.PI * 2,
      sw: gentle ? 0 : 0.25 + Math.random() * 0.55,
      o: 0.55 + Math.random() * 0.4,
      star: Math.random() < 0.28,
      spin: Math.random() * Math.PI,
    })
    const count = Math.round(Math.min(70, Math.max(24, (w * h) / 24000)) * (gentle ? 0.6 : 1))
    const flakes = Array.from({ length: count }, () => spawn(true))
    let raf = 0
    let last = performance.now()
    const tick = (t: number) => {
      const dt = Math.min(50, t - last) / 16.7
      last = t
      ctx.clearRect(0, 0, w, h)
      for (const f of flakes) {
        f.y += f.vy * dt
        f.sway += 0.012 * dt
        f.x += Math.sin(f.sway) * f.sw * 0.5 * dt
        if (f.y > h + 8) Object.assign(f, spawn(false))
        // pale winter blue reads as snow on the ivory page; a few flakes
        // are six-armed crystals, the rest soft dots
        if (f.star) {
          const arm = f.r * 2.1
          ctx.strokeStyle = `rgba(150,172,198,${f.o})`
          ctx.lineWidth = 1
          ctx.lineCap = "round"
          ctx.beginPath()
          for (let k = 0; k < 3; k++) {
            const a = f.spin + (k * Math.PI) / 3
            ctx.moveTo(f.x - Math.cos(a) * arm, f.y - Math.sin(a) * arm)
            ctx.lineTo(f.x + Math.cos(a) * arm, f.y + Math.sin(a) * arm)
          }
          ctx.stroke()
        } else {
          ctx.beginPath()
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
          ctx.fillStyle = `rgba(176,194,214,${f.o * 0.85})`
          ctx.fill()
        }
      }
      raf = requestAnimationFrame(tick)
    }
    const onVisibility = () => {
      cancelAnimationFrame(raf)
      if (!document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(tick)
      }
    }
    raf = requestAnimationFrame(tick)
    window.addEventListener("resize", resize)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", resize)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [gentle])
  return <canvas ref={ref} className="xmas-snow" aria-hidden="true" />
}

function SnowToggle({ off }: { off: boolean }) {
  return (
    <button
      type="button"
      className="xmas-toggle"
      aria-pressed={!off}
      aria-label={off ? "Turn snow on" : "Turn snow off"}
      title={off ? "Turn snow on" : "Turn snow off"}
      onClick={() => setSnowOff(!off)}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5M4 10.6l3.8-.4-1.5-3.5M20 13.4l-3.8.4 1.5 3.5M4 13.4l3.8.4-1.5 3.5M20 10.6l-3.8-.4 1.5-3.5" />
        {off ? <path d="M4 4l16 16" stroke="currentColor" strokeWidth="2" /> : null}
      </svg>
    </button>
  )
}

/** Mounted inside Nav: lights hang from the bar; snow and the toggle go to
 *  <body> so the bar's slide-away transform can't carry them. */
export default function Holiday() {
  const active = useSyncExternalStore(noop, seasonActive, () => false)
  const off = useSyncExternalStore(subscribeSnowPref, snowOff, () => false)
  const gentle = useSyncExternalStore(subscribeReduce, () => window.matchMedia(REDUCE).matches, () => false)

  useEffect(() => {
    document.documentElement.classList.toggle("xmas", active)
    return () => document.documentElement.classList.remove("xmas")
  }, [active])

  if (!active) return null
  return (
    <>
      <Lights />
      {createPortal(
        <>
          {off ? null : <Snow gentle={gentle} />}
          <SnowToggle off={off} />
        </>,
        document.body
      )}
    </>
  )
}
