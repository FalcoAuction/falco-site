import type { NextConfig } from "next";
import { COUNTIES } from "./src/app/foreclosure/county-list";

// The old static site served /counties/<name> and /counties/<name>.html.
// Google still crawls 73 of those URLs and gets a 404. A county that has
// a page now goes to it; every other old county URL goes to the hub.
const COUNTY_NAMES = COUNTIES.map((c) => c.slug.replace(/-county$/, "")).join("|");

const nextConfig: NextConfig = {
  reactCompiler: true,

  // The admin dashboard and the dialer were replaced by the CRM (/crm).
  // Old bookmarks and links in emails already sent keep working: a dialer
  // lead link resolves its pipeline key at /crm/l/[slug].
  async redirects() {
    return [
      // One canonical host: www.falco.llc permanently forwards to
      // falco.llc, keeping the path, so search engines see one site.
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.falco.llc" }],
        destination: "https://falco.llc/:path*",
        permanent: true,
      },
      { source: `/counties/:county(${COUNTY_NAMES})`, destination: "/foreclosure/:county-county", permanent: true },
      { source: `/counties/:county(${COUNTY_NAMES}).html`, destination: "/foreclosure/:county-county", permanent: true },
      { source: "/counties/:path*", destination: "/foreclosure", permanent: true },
      { source: "/index.html", destination: "/", permanent: true },
      { source: "/buyers.html", destination: "/buyers", permanent: true },
      { source: "/admin", destination: "/crm", permanent: false },
      { source: "/admin/login", destination: "/crm/login", permanent: false },
      { source: "/admin/math-sheet/:id", destination: "/crm/math-sheet/:id", permanent: false },
      { source: "/admin/:path*", destination: "/crm", permanent: false },
      { source: "/dialer", destination: "/crm", permanent: false },
      { source: "/dialer/:slug(login|inbox|drafts|surplus|agreement)", destination: "/crm", permanent: false },
      { source: "/dialer/:slug/:rest*", destination: "/crm/l/:slug", permanent: false },
      { source: "/operator/dialer", destination: "/crm", permanent: false },
      { source: "/team/dialer", destination: "/crm", permanent: false },
    ];
  },

  // Only HSTS was being sent. These are the low-risk headers that matter
  // for a site with an authenticated dialer and admin behind it.
  // A full Content-Security-Policy is deliberately not set here: it needs
  // to be validated against Google Analytics, Supabase and the video
  // assets first, and a wrong CSP silently breaks the app.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Clickjacking: nothing here should ever be framed, and the
          // dialer/admin are session-cookie authenticated.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          // Stop MIME sniffing on user-facing responses.
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Don't leak full lead URLs (which carry lead slugs) to
          // third-party sites in the Referer header.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // We ask for none of these; deny by default.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
      {
        // The partner desk is private to one auction firm: never cached,
        // never indexed, and its address is never passed on.
        source: "/desk/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
      {
        // The page a private link lands on holds the secret in its address, so
        // it may load nothing and call nowhere but this site.
        source: "/desk/open",
        headers: [
          { key: "Content-Security-Policy", value: "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" },
        ],
      },
      // The foreclosure sale check is never indexed or cached, switched on or off.
      { source: "/foreclosure/check", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "private, no-store" }] },
      // The CRM's talk-to-log button records the operator's own memo, so the
      // CRM alone may ask for the microphone. A later match wins in Next.js.
      {
        source: "/crm/:path*",
        headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=()" }],
      },
    ];
  },
};

export default nextConfig;
