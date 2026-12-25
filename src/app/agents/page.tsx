import AgentsContent from "./agents-content"
import VideoVisit from "../v2/video-visit"
import { ogMeta } from "@/lib/og"

const TITLE = "Agents: Earn 1% on the Listings That Won't Sell | FALCO"
const DESCRIPTION =
  "Your broker earns 1% of the winning bid on expireds, estates and foreclosures you send. A licensed TN firm sells it on a set date. No seller commission."

export const metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/agents" },
  ...ogMeta({ key: "agents", title: TITLE, description: DESCRIPTION, path: "/agents" }),
}

export default function AgentsPage() {
  return <><VideoVisit /><AgentsContent /></>
}
