import { notFound } from "next/navigation"
import { houseLookupEnabled } from "@/lib/house-lookup"
import CheckForm from "./check-form"

// Read the switch on every request, so turning it off takes the page down
// without a new build.
export const dynamic = "force-dynamic"

// Never indexed, on or off, and linked from nowhere: not in the nav, the
// county pages or the sitemap. next.config.ts sends the same as a header.
export const metadata = {
  title: "Foreclosure Sale Check | FALCO",
  description: "Check whether a foreclosure sale notice was published for a Tennessee address.",
  robots: { index: false, follow: false },
}

export default function ForeclosureCheckPage() {
  if (!houseLookupEnabled()) notFound()
  return <CheckForm />
}
