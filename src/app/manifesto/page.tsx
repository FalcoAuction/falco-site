import ManifestoContent from "./manifesto-content"
import { ogMeta } from "@/lib/og"

export const metadata = {
  title: "How FALCO Works: Distressed Asset Auctions in TN | FALCO",
  description:
    "When something has to sell fast, forced sales and cash offers leave money on the table. FALCO routes it to a licensed TN auction firm at no cost to you.",
  alternates: { canonical: "/manifesto" },
  ...ogMeta({
    key: "manifesto",
    title: "How FALCO Works: Distressed Asset Auctions in TN | FALCO",
    description: "When something has to sell fast, forced sales and cash offers leave money on the table. FALCO routes it to a licensed TN auction firm at no cost to you.",
    path: "/manifesto",
  }),
}

export default function ManifestoPage() {
  return <ManifestoContent />
}
