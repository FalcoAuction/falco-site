import ProfessionalsContent from "./professionals-content"
import { ogMeta } from "@/lib/og"

export const metadata = {
  title: "For Estate Attorneys, Trustees and Receivers in TN | FALCO",
  description:
    "One contact for every asset in an estate, bankruptcy or receivership. FALCO routes each to a licensed Tennessee auctioneer and delivers a sale record.",
  alternates: { canonical: "/professionals" },
  ...ogMeta({
    key: "professionals",
    title: "For Estate Attorneys, Trustees and Receivers in TN | FALCO",
    description: "One contact for every asset in an estate, bankruptcy or receivership. FALCO routes each to a licensed Tennessee auctioneer and delivers a sale record.",
    path: "/professionals",
  }),
}

export default function ProfessionalsPage() {
  return <ProfessionalsContent />
}
