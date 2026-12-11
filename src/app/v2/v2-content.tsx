"use client"

import Link from "next/link"
import { getImageProps } from "next/image"
import { PUBLIC_CONTACT } from "@/lib/public-contact"
import { FAQ_ITEMS } from "./faq-items"
import Holiday, { SantaHat } from "./holiday"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

/**
 * Homepage, ported from the standalone static build into Next.js.
 *
 * Markup and class names match falco-design.css one-for-one so the design
 * is identical; the behaviours that were plain-JS on the static site are
 * reimplemented here as React:
 *   - .r  -> .in       reveal-on-scroll (data-stagger cascade)
 *   - data-count       count-up figures
 *   - data-src         lazy video (mobile gets the lighter cut)
 *   - the ledger       interactive three-exit calculator
 * Links point at real app routes instead of the static .html files.
 */

const CLOSING = 5000

// Auction.com Auction Market Dispatch, Q3 2026 (HousingWire, Oct 23 2026):
// foreclosure auction buyers paid an average 65.3% of estimated retail
// value, and the foreclosure auction sales rate was 45.5%. So "the trustee
// sale leaves you nothing" is only true for the roughly half that go back
// to the bank. Where the homeowner has real equity, a third-party bid often
// clears the debt and the excess is surplus that legally belongs to them.
const FORECLOSURE_BID_RATIO = 0.653

const usd = (n: number) =>
  "$" + Math.round(Math.max(n, 0)).toLocaleString("en-US")

/* Reveal: adds .in to .r elements as they enter, cascading within a
   [data-stagger] group the way the static build did. */
export function useReveals() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".r"))
    if (!els.length) return
    // Reduced motion still reveals on scroll: the CSS turns the slide into
    // a fade in place, which isn't movement.
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          const el = e.target as HTMLElement
          const group = el.closest<HTMLElement>("[data-stagger]")
          let delay = 0
          if (group) {
            const step = Number(group.dataset.stagger || 0)
            const sibs = Array.from(group.querySelectorAll(".r"))
            delay = sibs.indexOf(el) * step
          }
          window.setTimeout(() => el.classList.add("in"), delay)
          io.unobserve(el)
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])
}

/* Numbers that glide to a new value instead of jumping: on first view
   they count up from zero, and after that each slider move rolls them to
   the new figure. Reduced motion shows the value as is. */
export function useTweened<T extends Record<string, number>>(
  target: T,
  ref: React.RefObject<HTMLElement | null>,
  dur = 650
): { v: T; seen: boolean } {
  const [v, setV] = useState<T>(target)
  const [seen, setSeen] = useState(false)
  const cur = useRef<T>(target)
  const raf = useRef(0)
  // A fresh object arrives every render; restart only when a value moves.
  const key = Object.values(target).map((n) => Math.round(n)).join(",")

  useEffect(() => {
    // Counting is not movement, so it runs under reduced motion too.
    const el = ref.current
    if (!el) {
      setSeen(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return
        io.disconnect()
        cur.current = Object.fromEntries(Object.keys(cur.current).map((k) => [k, 0])) as T
        setSeen(true)
      },
      { threshold: 0.35 }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [ref])

  useEffect(() => {
    if (!seen) return
    const from = cur.current
    const t0 = performance.now()
    cancelAnimationFrame(raf.current)
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / dur)
      const e = 1 - Math.pow(1 - p, 3)
      const next = Object.fromEntries(
        Object.keys(target).map((k) => [k, from[k] + (target[k] - from[k]) * e])
      ) as T
      cur.current = next
      setV(next)
      if (p < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
    // `key` stands in for `target`, which is a new object every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, seen, dur])

  return { v, seen }
}

/* Count-up for the hero figures. */
export function Count({ to, dur = 1100 }: { to: number; dur?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [n, setN] = useState(to)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let raf = 0
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return
        io.disconnect()
        setN(0)
        const t0 = performance.now()
        const tick = (t: number) => {
          const p = Math.min(1, (t - t0) / dur)
          setN(Math.round(to * (1 - Math.pow(1 - p, 3))))
          if (p < 1) raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      },
      { threshold: 0.5 }
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [to, dur])
  return <span ref={ref}>{n}</span>
}

/* Muted inline loops load on visibility, with a persistent user pause. */
export function LiteVideo({
  src,
  srcMob,
  poster,
  className,
}: {
  src: string
  srcMob?: string
  poster: string
  className?: string
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const userPaused = useRef(false)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const source = srcMob && window.matchMedia("(max-width: 820px)").matches ? srcMob : src
    let inView = false
    const syncPlayback = () => {
      if (!inView || document.hidden || userPaused.current) {
        video.pause()
        return
      }
      if (video.getAttribute("src") !== source) video.src = source
      video.muted = true
      // Browser autoplay restrictions leave the explicit Play button available.
      void video.play().catch(() => {})
    }
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      syncPlayback()
    }, { threshold: 0.1 })
    observer.observe(video)
    document.addEventListener("visibilitychange", syncPlayback)
    return () => {
      observer.disconnect()
      document.removeEventListener("visibilitychange", syncPlayback)
      video.pause()
    }
  }, [src, srcMob])

  const optimizedPoster = getImageProps({ src: poster, alt: "", width: 414, height: 276, quality: 75 }).props.src
  return (
    <div className="lite-video">
      <video ref={videoRef} className={className} poster={optimizedPoster} autoPlay muted loop playsInline preload="none" aria-label="FALCO auction introduction" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <button type="button" className="video-toggle" aria-label={playing ? "Pause video" : "Play video"} onClick={() => {
        const video = videoRef.current
        if (!video) return
        if (video.paused) {
          userPaused.current = false
          void video.play().catch(() => {})
        } else {
          userPaused.current = true
          video.pause()
        }
      }}>{playing ? "Pause" : "Play"}</button>
    </div>
  )
}

// Phones keep the sticky panel stack, but top:0 puts every panel's first
// line under the sticky nav, and a panel taller than the screen (the
// ledger is 1,444px at 375px) pins by its top so its bottom is never
// reachable before the next panel slides over it. Set each panel's `top`
// from measurements instead: the nav height when the panel fits, and
// viewport minus panel height (negative) when it doesn't, so it scrolls
// through fully and pins by its bottom edge. Desktop is left alone.
export function usePanelPins() {
  useEffect(() => {
    const panels = Array.from(document.querySelectorAll<HTMLElement>(".full"))
    const nav = document.querySelector<HTMLElement>("header.nav")
    if (!panels.length) return
    const apply = () => {
      const navH = nav?.offsetHeight ?? 0
      document.documentElement.style.setProperty("--navh", `${navH}px`)
      const mobile = window.innerWidth <= 900
      const vh = window.innerHeight
      for (const p of panels) {
        const h = p.offsetHeight
        if (!mobile) {
          // A desktop panel taller than the screen pins by its bottom
          // edge too, or the next panel covers its last rows unseen.
          p.style.top = h > vh ? `${vh - h}px` : ""
          continue
        }
        // Phones scroll plainly (falco-design.css drops the sticky
        // stack at this width), so no pin offset.
        p.style.top = ""
      }
    }
    apply()
    const ro = new ResizeObserver(apply)
    panels.forEach((p) => ro.observe(p))
    if (nav) ro.observe(nav)
    window.addEventListener("resize", apply)
    return () => {
      ro.disconnect()
      window.removeEventListener("resize", apply)
    }
  }, [])
}

// Deck effect: as the next panel slides over a pinned one, scale and dim
// the one underneath (depth 0 when the next panel's top is at the bottom
// of the screen, 1 when it has covered the panel).
export function useStackDepth() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    // Phones scroll plainly: the scale-and-dim deck read as too busy there.
    if (window.matchMedia("(max-width: 900px)").matches) return
    const panels = Array.from(document.querySelectorAll<HTMLElement>(".full"))
    if (panels.length < 2) return
    let raf = 0
    const tick = () => {
      raf = 0
      const vh = window.innerHeight
      for (let i = 0; i < panels.length - 1; i++) {
        const nextTop = panels[i + 1].getBoundingClientRect().top
        const depth = Math.min(1, Math.max(0, 1 - nextTop / vh))
        const st = panels[i].style
        if (depth === 0) {
          st.transform = ""
          st.filter = ""
        } else {
          st.transform = `scale(${(1 - 0.07 * depth).toFixed(4)})`
          st.filter = `brightness(${(1 - 0.45 * depth).toFixed(3)})`
        }
      }
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(tick)
    }
    tick()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])
}

export default function V2Content() {
  useReveals()
  usePanelPins()
  useStackDepth()
  return (
    <>
      <Nav />
      <main id="main">
        <Hero />
        <WhyWeExist />
        <ThreeWaysIn />
        <Ledger />
        <ThreeSteps />
        <Incentive />
        <Faq />
        <ClosingCta />
      </main>
      <Foot />
    </>
  )
}

export function Nav() {
  const [stuck, setStuck] = useState(false)
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDialogElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  // Phones: the bar slides away while scrolling down and comes back on any
  // scroll up, so each section gets the whole screen. Desktop keeps it.
  const [away, setAway] = useState(false)

  useEffect(() => {
    const phone = window.matchMedia("(max-width: 640px)")
    // A 6px flip made the bar twitch with iOS momentum and the address bar
    // resizing. Now it takes a deliberate move: 24px down to hide, 48px up
    // to come back, ignoring the rubber-band bounce at the bottom, and it
    // reads the scroll at most once a frame.
    let lastY = window.scrollY
    let run = 0
    let frame = 0
    const update = () => {
      frame = 0
      const y = window.scrollY
      setStuck(y > 8)
      if (!phone.matches || y < 120) {
        setAway(false)
        lastY = y
        run = 0
        return
      }
      const atBottom = y + window.innerHeight >= document.documentElement.scrollHeight - 4
      const dy = y - lastY
      lastY = y
      if (atBottom || dy === 0) return
      run = Math.sign(dy) === Math.sign(run) ? run + dy : dy
      if (run > 24) setAway(true)
      else if (run < -48) setAway(false)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    const dialog = menu.current
    if (!dialog) return
    if (!open) { if (dialog.open) dialog.close(); return }
    const trigger = menuButton.current
    const previous = document.body.style.overflow
    dialog.showModal()
    document.body.style.overflow = "hidden"
    const wide = window.matchMedia("(min-width: 821px)")
    const resized = () => { if (wide.matches) setOpen(false) }
    wide.addEventListener("change", resized)
    return () => {
      document.body.style.overflow = previous
      if (dialog.open) dialog.close()
      trigger?.focus({ preventScroll: true })
      wide.removeEventListener("change", resized)
    }
  }, [open])

  const close = () => setOpen(false)

  return (
    <header className={`nav${stuck ? " stuck" : ""}${open ? " menu-open" : ""}${away && !open ? " away" : ""}`}>
      <Link className="brand" href="/" onClick={close}>
        <SantaHat className="xmas-hat brand-hat" />
        FALCO
      </Link>
      <Holiday />
      <nav className="dnav" aria-label="Main">
        {NAV_LINKS.map((l) => (
          <Link key={l.href} href={l.href}>
            {l.label}
          </Link>
        ))}
        <Link className="pill dark" href="/start">
          Start here <sub>→</sub>
        </Link>
      </nav>
      <Link className="mobile-start pill dark" href="/start">Start here</Link>
      {/* Phones get a full-screen dark panel instead of the inline links. */}
      <button
        ref={menuButton}
        className="navtog"
        type="button"
        aria-expanded={open}
        aria-controls="menu"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="burger" aria-hidden="true">
          <i />
          <i />
        </span>
      </button>
      <dialog ref={menu} id="menu" className={`mnav${open ? " open" : ""}`} aria-label="Main menu" onCancel={() => setOpen(false)} onClose={() => setOpen(false)} onKeyDown={(event) => {
        if (event.key !== "Tab") return
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href], button')).filter(el => el.tabIndex >= 0)
        const first = items[0], last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }}>
        {/* The dialog sits above the bar, so it carries its own top row:
            the wordmark where it always is, and the close button where
            the menu button was. */}
        <div className="mnav-top">
          <Link className="brand" href="/" onClick={close} tabIndex={open ? 0 : -1}>
            FALCO
          </Link>
          <button type="button" className="mnav-x" onClick={close} aria-label="Close menu">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <ol>
          {NAV_LINKS.map((l, i) => (
            <li key={l.href} style={{ "--i": i } as React.CSSProperties}>
              <Link href={l.href} onClick={close} tabIndex={open ? 0 : -1}>
                {l.label}
                <sub>→</sub>
              </Link>
            </li>
          ))}
        </ol>
        <div className="mnav-foot">
          <Link className="pill dark" href="/start" onClick={close} tabIndex={open ? 0 : -1}>
            Start here <sub>→</sub>
          </Link>
          <p>
            <a href={`mailto:${PUBLIC_CONTACT.email}`} tabIndex={open ? 0 : -1}>{PUBLIC_CONTACT.email}</a>
            <span aria-hidden="true"> · </span>
            <a href={`tel:${PUBLIC_CONTACT.telephone}`} tabIndex={open ? 0 : -1}>{PUBLIC_CONTACT.phone}</a>
          </p>
          <span>Patrick Armour, TN Auctioneer #7622</span>
        </div>
      </dialog>
    </header>
  )
}

const NAV_LINKS = [
  { href: "/manifesto", label: "How it works" },
  { href: "/professionals", label: "Professionals" },
  { href: "/agents", label: "Agents" },
  { href: "/partners", label: "Auction firms" },
  { href: "/buyers", label: "Buyers" },
  { href: "/guides", label: "Guides" },
]

function Hero() {
  return (
    <section className="hero full">
      <div className="hcard">
        <div className="hcopy" data-stagger="90">
          <h1 className="d1 r">Built to keep your equity.</h1>
          <p className="lede r">
            We find Tennessee homes headed for the courthouse and route them to
            a marketed auction, before the trustee sale takes what you&apos;ve
            spent years building.
          </p>
          <div className="pills r">
            <Link className="pill light" href="/homeowners">
              Get your numbers <sub>→</sub>
            </Link>
            <a className="pill line" href="#math">
              See the math
            </a>
          </div>
        </div>
        <div className="hmedia">
          <div className="frame">
            <LiteVideo
              src="/media/hero.mp4"
              srcMob="/media/hero-mob.mp4"
              poster="/media/hero.jpg"
            />
          </div>
        </div>
      </div>
      <div className="hero-stats">
        <div className="stats" data-stagger="90">
          <div className="stat r">
            <b>
              <Count to={32} />
            </b>
            <span>Counties with a local guide.</span>
          </div>
          <div className="stat r">
            <b>${<Count to={0} />}</b>
            <span>Cost to the homeowner.</span>
          </div>
          <div className="stat r">
            <b>45&ndash;75</b>
            <span>Days from decision to closing.</span>
          </div>
          <div className="stat r">
            <b>10%</b>
            <span>Buyer&rsquo;s premium. They pay it, not you.</span>
          </div>
        </div>
      </div>
    </section>
  )
}

function WhyWeExist() {
  return (
    <section className="sec full">
      <div className="wrap">
        <div className="split">
          <div data-stagger="80">
            <p className="lbl r">Why we exist</p>
            <h2 className="d2 r">
              Two of three ways
              <br />
              out end at zero.
            </h2>
          </div>
          <div data-stagger="80">
            <p className="lede r">
              When a home heads for the courthouse the bank takes it, or a cash
              buyer takes most of it. Both are the default.
            </p>
            <p className="lede r">
              The third way, keeping the equity and still hitting the
              lender&apos;s deadline, only happens if someone builds it. So we
              did.
            </p>
            <p className="r">
              <Link className="pill line" href="/manifesto">
                Read the manifesto <sub>→</sub>
              </Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}

function ThreeWaysIn() {
  const lanes = [
    {
      href: "/homeowners",
      img: "/media/homeowner.jpg",
      h: "Homeowners",
      p: "There's a sale date on your house. Get all three numbers before you sign anything.",
      cta: "Get my numbers",
    },
    {
      href: "/buyers",
      img: "/media/house-white.jpg",
      h: "Buyers",
      p: "Equity-positive Tennessee homes with clean title. Before the MLS, before Auction.com.",
      cta: "Register for access",
    },
    {
      href: "/partners",
      img: "/media/partner.jpg",
      h: "Auction firms",
      p: "Qualified sellers with verified equity and real deadlines. You run the sale.",
      cta: "Partner with us",
    },
  ]
  return (
    <section className="sec full">
      <div className="wrap">
        <div className="head">
          <div data-stagger="80">
            <p className="lbl r">Who you are</p>
            <h2 className="d2 r">Three ways in.</h2>
          </div>
          <p className="lede note r">
            Whichever one is yours, the numbers are on the table from the first
            conversation.
          </p>
        </div>
        <div className="grid3" data-stagger="90">
          {lanes.map((l) => (
            <Link className="tile r" key={l.href} href={l.href}>
              <span className="media">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={l.img} alt="" loading="lazy" decoding="async" />
              </span>
              <h3 className="d3">{l.h}</h3>
              <p>{l.p}</p>
              <span className="pill line">
                {l.cta} <sub>→</sub>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}

const MEDIANS = [
  { label: "Davidson · $484k", v: 484000 },
  { label: "Knox · $391k", v: 391000 },
  { label: "Shelby · $222k", v: 222000 },
]

export function Ledger({ full = true, showDetailsLink = true }: { full?: boolean; showDetailsLink?: boolean } = {}) {
  const [value, setValue] = useState(484000)
  const [ltv, setLtv] = useState(60)

  const m = useMemo(() => {
    const owed = Math.round(value * (ltv / 100))
    const cash = 0.65 * value - owed
    const lo = 0.8 * value - owed - CLOSING
    const hi = 0.88 * value - owed - CLOSING
    // What a third-party bidder at auction would likely leave behind
    // once the debt is paid. Zero when the debt swallows the bid.
    const surplus = Math.max(0, FORECLOSURE_BID_RATIO * value - owed)
    const scale = Math.max(hi, cash, 1)
    return { owed, cash, lo, hi, surplus, scale }
  }, [value, ltv])

  const pickMedian = useCallback((v: number) => setValue(v), [])
  const ledgerRef = useRef<HTMLDivElement>(null)
  // Displayed figures roll to each new value; the warnings and bar
  // widths read the exact numbers.
  const { v: t, seen } = useTweened(
    { surplus: m.surplus, cash: m.cash, lo: m.lo, hi: m.hi, gapLow: Math.max(m.lo, 0) - Math.max(m.cash, 0), gap: Math.max(m.hi, 0) - Math.max(m.cash, 0) },
    ledgerRef
  )

  return (
    <section className={full ? "sec full" : "sec"} id="math">
      <div className="wrap">
        <div className="head">
          <div data-stagger="80">
            <p className="lbl r">The math</p>
            <h2 className="d2 r">Run your numbers.</h2>
          </div>
          <p className="lede note r">
            One house, three exits. Move the sliders. This is the same
            arithmetic we put in writing on the first call.
          </p>
        </div>

        {/* A data attribute, not a class: React rewriting className here
            would wipe the reveal's `.in` and leave the ledger hidden. */}
        <div className="ledger r" data-counted={seen ? "" : undefined} id="ledger" ref={ledgerRef}>
          <div className="lg-top">
            <div>
              <p className="lbl" style={{ marginBottom: 12 }}>
                Start from a county median
              </p>
              <div className="chips">
                {MEDIANS.map((c) => (
                  <button
                    key={c.v}
                    className="chip"
                    type="button"
                    aria-pressed={value === c.v}
                    onClick={() => pickMedian(c.v)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="xs" style={{ maxWidth: "28ch", margin: 0 }}>
              Medians per Redfin and Zillow, December 2025.
            </p>
          </div>

          <div className="lg-body">
            <div className="lg-in">
              <div className="fld">
                <div className="top">
                  <label htmlFor="lgValue">What it&apos;s worth</label>
                  <output id="lgValueOut">{usd(value)}</output>
                </div>
                <input
                  type="range"
                  id="lgValue"
                  min={80000}
                  max={1500000}
                  step={1000}
                  value={value}
                  onChange={(e) => setValue(+e.target.value)}
                />
              </div>
              <div className="fld">
                <div className="top">
                  <label htmlFor="lgLtv">What&apos;s still owed</label>
                  <output id="lgLtvOut">
                    {usd(m.owed)} &middot; {ltv}%
                  </output>
                </div>
                <input
                  type="range"
                  id="lgLtv"
                  min={0}
                  max={98}
                  step={1}
                  value={ltv}
                  onChange={(e) => setLtv(+e.target.value)}
                />
              </div>

              {/* Only claim the auction clears when it actually does. */}
              {m.hi <= 0 ? (
                <div className="warn">
                  At this balance nothing clears the loan, not a cash offer and
                  not an auction. That usually points toward a short sale, a
                  loan modification or bankruptcy counsel instead. Call us
                  anyway and we&apos;ll tell you straight what we see.
                </div>
              ) : m.cash < 0 ? (
                <div className="warn">
                  At this balance a cash buyer can&apos;t clear your loan. To
                  make it work they&apos;d ask you to bring{" "}
                  <strong>{usd(Math.abs(m.cash))}</strong> to closing, or they
                  walk away. A marketed auction still clears it.
                </div>
              ) : null}
            </div>

            <div className="lg-out">
              <div className="res">
                <div className="row r-zero">
                  <span className="nm">Trustee sale runs</span>
                  <span className="vv">
                    {m.surplus > 0 ? `$0 – ${usd(t.surplus)}` : "$0"}
                  </span>
                  <span className="sub">
                    {m.surplus > 0
                      ? "Nothing if the bank takes it back, which is about half of sales. If a bidder clears your debt the surplus is yours, but you have to claim it and it takes months."
                      : "The bank takes it for the loan balance."}
                  </span>
                  <span
                    className="bar"
                    style={
                      {
                        "--w": `${((m.surplus / m.scale) * 100).toFixed(1)}%`,
                      } as React.CSSProperties
                    }
                  >
                    <i />
                  </span>
                </div>
                <div className="row r-cash">
                  <span className="nm">Investor offer (65% assumption)</span>
                  <span className="vv">{usd(t.cash)}</span>
                  <span className="sub">
                    Modeled at 65% of value, less what you owe. Replace with an actual offer.
                  </span>
                  <span
                    className="bar"
                    style={
                      {
                        "--w": `${((Math.max(m.cash, 0) / m.scale) * 100).toFixed(1)}%`,
                      } as React.CSSProperties
                    }
                  >
                    <i />
                  </span>
                </div>
                <div className="row r-auct">
                  <span className="nm">Marketed auction</span>
                  <span className="vv">
                    {m.hi <= 0 ? "$0" : `${usd(t.lo)} – ${usd(t.hi)}`}
                  </span>
                  <span className="sub">
                    Modeled at 80% to 88% of value, less loan and closing costs. A planning range, not a forecast.
                  </span>
                  <span
                    className="bar"
                    style={
                      {
                        "--w": `${((Math.max(m.hi, 0) / m.scale) * 100).toFixed(1)}%`,
                      } as React.CSSProperties
                    }
                  >
                    <i />
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="lg-foot">
            <p className="sm" style={{ margin: 0, maxWidth: "46ch" }}>
              The modeled difference between auction and investor offer is{" "}
              <strong style={{ color: "var(--ink)" }}>
                {usd(t.gapLow)} to {usd(t.gap)}
              </strong>
              . It depends on the sale price and actual costs; it is not a promised gain.
            </p>
            {showDetailsLink && <Link className="pill light" href="/math">
              Show the math <sub>→</sub>
            </Link>}
          </div>
        </div>

        <p className="disc">
          Illustrative, not an appraisal or an offer. Your real numbers depend
          on condition, title, lien position and the sale date. Trustee-sale
          range assumes a third-party bidder at 65.3% of value, the Q3 2026
          national average reported by Auction.com; surplus is paid only
          after sale costs and valid liens. Ask the trustee about disbursement; disputed funds may require a court claim.
        </p>
      </div>
    </section>
  )
}

function ThreeSteps() {
  const steps = [
    {
      n: "Step 01",
      h: "We read the filings",
      p: "Trustee notices are public record. We read them daily, so we reach you while there's still time.",
    },
    {
      n: "Step 02",
      h: "You get all three numbers",
      p: "A free 15-minute call: what the trustee sale, a cash offer and an auction each leave you. In writing.",
    },
    {
      n: "Step 03",
      h: "We sell before the date",
      p: "A state-licensed Tennessee firm runs the sale, timed to close ahead of your trustee date.",
    },
  ]
  return (
    <section className="sec full">
      <div className="wrap">
        <div className="head">
          <div data-stagger="80">
            <p className="lbl r">How it works</p>
            <h2 className="d2 r">Three steps.</h2>
          </div>
          <p className="lede note r">
            Stop after any one of them. Nothing is owed either way.
          </p>
        </div>
        <div className="fcard plate r">
          <div className="steps" data-stagger="90">
            {steps.map((s) => (
              <div className="step r" key={s.n}>
                <p className="lbl">{s.n}</p>
                <h3 className="d3">{s.h}</h3>
                <p>{s.p}</p>
              </div>
            ))}
          </div>
          <div className="r plate-foot">
            <p className="sm" style={{ margin: 0 }}>
              Every filing we can reach, across Tennessee, every business day.
            </p>
            <Link className="pill light" href="/homeowners">
              Get your numbers <sub>→</sub>
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}

function Incentive() {
  return (
    <section className="sec full">
      <div className="wrap">
        <div className="split">
          <div data-stagger="80">
            <p className="lbl r">The incentive</p>
            <h2 className="d2 r">
              We don&apos;t buy
              <br />
              your house.
            </h2>
          </div>
          <div data-stagger="80">
            <p className="lede r">
              If we did, every dollar we made on the spread would be a dollar
              out of your equity.
            </p>
            <p className="lede r">
              Instead we&apos;re paid from the buyer&apos;s premium, the way
              auction houses have been paid for two hundred years. So we have no
              reason to push your price down and every reason to push it up.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}

/* The page emits FAQPage structured data, which Google requires to mirror
   content the visitor can actually see, so the questions have to be on the
   page. Native <details> keeps every answer in the server-rendered HTML. */
function Faq() {
  return (
    <section className="sec full" id="faq">
      <div className="wrap">
        <div className="head">
          <div data-stagger="80">
            <p className="lbl r">Common questions</p>
            <h2 className="d2 r">Straight answers.</h2>
          </div>
        </div>
        <div className="faq r">
          {FAQ_ITEMS.map((item) => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

function ClosingCta() {
  return (
    <section className="sec full">
      <div className="wrap">
        <div className="fcard plate r" style={{ textAlign: "center" }}>
          <h2
            className="d2"
            style={{ margin: "0 auto", maxWidth: "22ch", textWrap: "balance" }}
          >
            Get the math before
            <br />
            you sign anything.
          </h2>
          <p
            className="lede"
            style={{ margin: "18px auto 0", maxWidth: "52ch" }}
          >
            Thirty minutes to learn what your house would actually clear is the
            highest-paying half hour you&apos;ll ever work. We&apos;ll do it
            free, even if you go elsewhere.
          </p>
          <div
            className="pills"
            style={{ justifyContent: "center", marginTop: 26 }}
          >
            <Link className="pill light" href="/homeowners">
              Get your numbers <sub>→</sub>
            </Link>
            <a className="pill line" href="mailto:help@falco.llc">
              help@falco.llc
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

export function Foot() {
  const cols: Array<{ h: string; links: Array<{ href: string; label: string }> }> = [
    {
      h: "Start here",
      links: [
        { href: "/start", label: "Tell us what happened" },
        { href: "/professionals", label: "Attorneys and trustees" },
        { href: "/agents", label: "Real estate agents" },
        { href: "/partners", label: "Auction firms" },
        { href: "/buyers", label: "Buyers" },
      ],
    },
    {
      h: "Situations",
      links: [
        { href: "/situations/estate", label: "A death in the family" },
        { href: "/situations/business-closing", label: "A business closing" },
        { href: "/situations/foreclosure", label: "A sale date on the house" },
        { href: "/situations/bankruptcy", label: "Bankruptcy or receivership" },
        { href: "/situations/lien-sale", label: "A lien sale" },
        { href: "/situations/hard-to-sell", label: "Land or buildings" },
      ],
    },
    {
      h: "Learn",
      links: [
        { href: "/guides", label: "Guides" },
        { href: "/foreclosure", label: "Foreclosure by county" },
        { href: "/guides/why-auction", label: "Why auction" },
        { href: "/math", label: "The math" },
        { href: "/manifesto", label: "Manifesto" },
      ],
    },
    {
      h: "Company",
      links: [
        { href: "/inquiry", label: "Contact" },
        { href: "/privacy", label: "Privacy" },
        { href: "/terms", label: "Terms" },
        { href: "/sms-consent", label: "Text opt-in" },
      ],
    },
  ]
  return (
    <footer className="foot">
      {/* .fcard is the dark plate the footer palette (white links,
          on-dark-mute headings) was written for; on .wrap they were
          white on ivory. */}
      <div className="fcard">
        <div className="fgrid">
          <div>
            <Link className="brand" href="/">
              FALCO
            </Link>
            <p className="sm" style={{ maxWidth: "30ch", marginTop: 14 }}>
              Tennessee distressed asset intelligence and auction routing.
              Patrick Armour, TN Auctioneer #7622.
            </p>
            <p className="sm" style={{ marginTop: 10 }}>
              <a href={`mailto:${PUBLIC_CONTACT.email}`}>{PUBLIC_CONTACT.email}</a><br /><a href={`tel:${PUBLIC_CONTACT.telephone}`}>{PUBLIC_CONTACT.phone}</a>
            </p>
          </div>
          {cols.map((c) => (
            <div key={c.h}>
              <p className="lbl">{c.h}</p>
              <ul className="clist">
                {c.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="sm firm-disclosure">FALCO is not a real estate brokerage. Real estate sales are conducted by the licensed firm identified in your written agreement. Patrick is not currently affiliated with a sponsoring real estate firm.</p>
        <div className="fbot">
          <span>© 2026 FALCO</span>
          <span className="xmas-greet">Happy holidays from FALCO</span>
          <span>Tennessee</span>
        </div>
      </div>
    </footer>
  )
}
