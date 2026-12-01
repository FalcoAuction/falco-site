'use client'

import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useEffect, useEffectEvent, useMemo, useState } from "react"

type VaultListingStatus = "active" | "claimed" | "expired"
type VaultRoutingState = "open" | "in_discussion" | "reserved" | "closed"
type VaultValidationOutcome =
  | "validated_execution_path"
  | "needs_more_info"
  | "no_real_control_path"
  | "low_leverage"
  | "dead_lead"
type VaultExecutionLane =
  | "borrower_side"
  | "lender_trustee"
  | "auction_only"
  | "mixed"
  | "unclear"
type VaultOperatorFeedbackSignal =
  | "worth_pursuing"
  | "too_late"
  | "too_lender_controlled"
  | "owner_has_room"
  | "no_contact_path"
  | "needs_more_info"
  | "bad_noisy_lead"
  | "good_upstream_candidate"
  | "not_auction_lane"

type VaultListing = {
  slug: string
  title: string
  market: string
  county: string
  status: VaultListingStatus
  distressType: string
  auctionWindow: string
  summary: string
  publicTeaser: string
  packetUrl: string
  packetLabel: string
  sourceLeadKey: string
  createdAt: string
  expiresAt?: string
  claimedAt?: string
  claimedBy?: string
  falcoScore?: number | null
  auctionReadiness?: string
  equityBand?: string
  dtsDays?: number | null
  currentSaleDate?: string
  originalSaleDate?: string
  distressRecordedAt?: string
  contactReady?: boolean
  propertyIdentifier?: string
  ownerName?: string
  ownerMail?: string
  lastSaleDate?: string
  mortgageLender?: string
  mortgageAmount?: number | null
  yearBuilt?: number | null
  buildingAreaSqft?: number | null
  beds?: number | null
  baths?: number | null
  topTierReady?: boolean
  vaultPublishReady?: boolean
  dataNotes?: string[]
  validationOutcome?: VaultValidationOutcome
  executionLane?: VaultExecutionLane
  validationNote?: string
  routingState?: VaultRoutingState
  routingReservedByEmail?: string
  routingReservedByName?: string
  pursuitRequestCount?: number
  contactPathQuality?: string
  controlParty?: string
  ownerAgency?: string
  interventionWindow?: string
  lenderControlIntensity?: string
  influenceability?: string
  executionPosture?: string
  workabilityBand?: string
  debtConfidence?: string
  ownerPhonePrimary?: string
  ownerPhoneSecondary?: string
  ownerPhoneDncStatus?: string
  contactTargetRole?: string
  saleControllerName?: string | null
  saleControllerPhonePrimary?: string | null
  saleControllerPhoneSecondary?: string | null
  trusteePhonePublic?: string | null
  noticePhone?: string | null
  mortgageDate?: string
  mortgageCurrentDate?: string
  mortgageCurrentLender?: string
  mortgageOriginalLender?: string
  mortgageNoticeHolder?: string
  suggestedExecutionLane?: string
  suggestedLaneConfidence?: string
  suggestedLaneReasons?: string[]
  saleStatus?: string
  recommendedAction?: string
  recommendedActionReasons?: string[]
}

type PursuitState = {
  routingState: VaultRoutingState
  requestCount: number
  reservedByCurrentUser: boolean
  hasRequestedByCurrentUser: boolean
}

type PartnerFeedbackRecord = {
  requestId: string
  listingSlug: string
  email: string
  partnerName: string
  outcome: VaultValidationOutcome
  executionLane: VaultExecutionLane
  note: string
  feedbackSignals: VaultOperatorFeedbackSignal[]
  contactAttempted: boolean
  submittedAt: string
}

type PartnerFeedbackSummary = {
  totalResponses: number
  outcomeCounts: Array<{
    outcome: VaultValidationOutcome
    count: number
  }>
  signalCounts: Array<{
    signal: VaultOperatorFeedbackSignal
    count: number
  }>
}

const FEEDBACK_SIGNAL_OPTIONS: VaultOperatorFeedbackSignal[] = [
  "worth_pursuing",
  "good_upstream_candidate",
  "owner_has_room",
  "too_late",
  "too_lender_controlled",
  "no_contact_path",
  "needs_more_info",
  "bad_noisy_lead",
  "not_auction_lane",
]

type VaultPayload = {
  ok?: boolean; error?: string; approved?: boolean; email?: string; sent?: boolean; message?: string
  listing?: VaultListing | null; accepted?: boolean
  routingState?: VaultRoutingState; requestCount?: number; reservedByCurrentUser?: boolean; hasRequestedByCurrentUser?: boolean
  record?: PartnerFeedbackRecord | null; summary?: PartnerFeedbackSummary | null
}
type VaultResponse = { ok: boolean; status: number; data: VaultPayload }

// One current request per resource. Checking identity after JSON parsing also
// rejects late responses from transports that ignore AbortSignal.
function createVaultRequests() {
  const active = new Map<string, AbortController>()
  const cancel = (key: string) => { active.get(key)?.abort(); active.delete(key) }
  return {
    cancel,
    cancelAll() { for (const controller of active.values()) controller.abort(); active.clear() },
    start(key: string, url: string, init: RequestInit = {}) {
      cancel(key)
      const controller = new AbortController()
      active.set(key, controller)
      const current = () => active.get(key) === controller && !controller.signal.aborted
      const result = (async (): Promise<VaultResponse> => {
        let status = 0
        try {
          const res = await fetch(url, { cache: "no-store", ...init, signal: controller.signal })
          status = res.status
          const data: unknown = await res.json()
          return { ok: res.ok, status, data: data && typeof data === "object" && !Array.isArray(data) ? data as VaultPayload : {} }
        } catch {
          return { ok: false, status, data: {} }
        }
      })()
      return { result, current, cancel: () => { if (current()) cancel(key) } }
    },
  }
}

function useVaultRead(requests: ReturnType<typeof createVaultRequests>, key: string, url: string, enabled: boolean, onResult: (res: VaultResponse) => void) {
  const [version, setVersion] = useState(0)
  const request = useMemo(() => ({ url, enabled, version }), [url, enabled, version])
  const [settled, setSettled] = useState<typeof request | null>(null)
  const receive = useEffectEvent(onResult)
  useEffect(() => {
    if (!request.enabled) return
    const job = requests.start(key, request.url)
    void job.result.then((res) => {
      if (!job.current()) return
      receive(res)
      setSettled(request)
    })
    return job.cancel
  }, [key, request, requests])
  return {
    loading: enabled && settled !== request,
    reload() { requests.cancel(key); setVersion((v) => v + 1) },
    cancel() { requests.cancel(key); setSettled(request) },
  }
}

function readinessClasses(readiness?: string) {
  if (readiness === "READY_TO_CALL" || readiness === "GREEN") return "text-emerald-200"
  if (readiness === "REVIEW_FIRST" || readiness === "EARLY_STAGE" || readiness === "YELLOW" || readiness === "PARTIAL") return "text-amber-200"
  return "text-white/70"
}

function readinessLabel(readiness?: string) {
  if (readiness === "READY_TO_CALL") return "Ready to Call"
  if (readiness === "REVIEW_FIRST") return "Review First"
  if (readiness === "EARLY_STAGE") return "Early Stage"
  if (readiness === "MONITOR") return "Monitor"
  if (readiness === "GREEN") return "Ready to Call"
  if (readiness === "YELLOW") return "Review First"
  if (readiness === "PARTIAL") return "Early Stage"
  if (readiness === "RED") return "Monitor"
  return readiness || "Unknown"
}

function routingStateCopy(state: VaultRoutingState) {
  if (state === "reserved") return "Reserved"
  if (state === "in_discussion") return "In Discussion"
  if (state === "closed") return "Closed"
  return "Open"
}

function validationOutcomeCopy(value?: VaultListing["validationOutcome"]) {
  if (value === "validated_execution_path") return "Partner Validated"
  if (value === "needs_more_info") return "Needs More Info"
  if (value === "no_real_control_path") return "No Control Path"
  if (value === "low_leverage") return "Low Leverage"
  if (value === "dead_lead") return "Dead Lead"
  return "Pending Validation"
}

function executionLaneCopy(value?: VaultListing["executionLane"]) {
  if (value === "borrower_side") return "Borrower Side"
  if (value === "lender_trustee") return "Lender / Trustee"
  if (value === "auction_only") return "Auction Only"
  if (value === "mixed") return "Mixed"
  return "Unclear"
}

function feedbackSignalCopy(value: VaultOperatorFeedbackSignal) {
  if (value === "worth_pursuing") return "Worth Pursuing"
  if (value === "too_late") return "Too Late"
  if (value === "too_lender_controlled") return "Too Lender-Controlled"
  if (value === "owner_has_room") return "Owner Has Room"
  if (value === "no_contact_path") return "No Contact Path"
  if (value === "needs_more_info") return "Needs More Info"
  if (value === "bad_noisy_lead") return "Bad / Noisy Lead"
  if (value === "good_upstream_candidate") return "Good Upstream Candidate"
  return "Not Auction Lane"
}

function feedbackOutcomeActionCopy(value: VaultValidationOutcome) {
  if (value === "validated_execution_path") return "Worth Pursuing"
  if (value === "needs_more_info") return "Needs Info"
  if (value === "no_real_control_path") return "Too Controlled"
  if (value === "low_leverage") return "Too Late"
  return "Bad Lead"
}

function detailValue(value?: string | number | null) {
  if (typeof value === "number") return String(value)
  if (typeof value === "string" && value.trim()) return value
  return "Unavailable"
}

function formatDisplayDate(value?: string) {
  const raw = String(value ?? "").trim()
  if (!raw) return "Unavailable"

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  const parsed = dateOnly
    ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12))
    : new Date(raw)

  if (Number.isNaN(parsed.getTime())) return raw

  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

function saleWindowHeadline(listing: VaultListing) {
  if (listing.currentSaleDate) {
    if (typeof listing.dtsDays === "number") {
      if (listing.dtsDays < 0) return "Expired"
      if (listing.dtsDays === 0) return "Sale Today"
      return `${listing.dtsDays} Day${listing.dtsDays === 1 ? "" : "s"}`
    }
    return formatDisplayDate(listing.currentSaleDate)
  }

  return listing.auctionWindow || "Unavailable"
}

function saleWindowDetail(listing: VaultListing) {
  const parts: string[] = []

  if (listing.currentSaleDate) {
    parts.push(`Sale ${formatDisplayDate(listing.currentSaleDate)}`)
  } else if (listing.auctionWindow) {
    parts.push(listing.auctionWindow)
  }

  if (listing.distressRecordedAt) {
    parts.push(`Recorded ${formatDisplayDate(listing.distressRecordedAt)}`)
  } else if (listing.originalSaleDate && listing.originalSaleDate !== listing.currentSaleDate) {
    parts.push(`Originally ${formatDisplayDate(listing.originalSaleDate)}`)
  }

  return parts.join(" • ") || "Timeline refreshes automatically"
}

function parseSaleDate(value?: string) {
  const raw = String(value ?? "").trim()
  if (!raw) return null

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  const parsed = dateOnly
    ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12))
    : new Date(raw)

  if (Number.isNaN(parsed.getTime())) return null
  return parsed
}

function liveDtsDays(listing: VaultListing) {
  const saleDate = parseSaleDate(listing.currentSaleDate)
  if (!saleDate) return listing.dtsDays

  const now = new Date()
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const saleDay = Date.UTC(saleDate.getUTCFullYear(), saleDate.getUTCMonth(), saleDate.getUTCDate())

  return Math.round((saleDay - today) / 86400000)
}

function refreshedSaleWindowHeadline(listing: VaultListing) {
  const daysToSale = liveDtsDays(listing)

  if (listing.currentSaleDate) {
    if (typeof daysToSale === "number") {
      if (daysToSale < 0) return "Expired"
      if (daysToSale === 0) return "Sale Today"
      return `${daysToSale} Day${daysToSale === 1 ? "" : "s"}`
    }

    return formatDisplayDate(listing.currentSaleDate)
  }

  return listing.auctionWindow || "Unavailable"
}

function refreshedSaleWindowDetail(listing: VaultListing) {
  const parts: string[] = []
  const daysToSale = liveDtsDays(listing)

  if (typeof daysToSale === "number" && listing.currentSaleDate) {
    if (daysToSale < 0) {
      parts.push(`Expired ${formatDisplayDate(listing.currentSaleDate)}`)
    } else if (daysToSale === 0) {
      parts.push(`Sale Today | ${formatDisplayDate(listing.currentSaleDate)}`)
    } else {
      parts.push(`${daysToSale} day${daysToSale === 1 ? "" : "s"} | ${formatDisplayDate(listing.currentSaleDate)}`)
    }
  } else if (listing.currentSaleDate) {
    parts.push(`Sale ${formatDisplayDate(listing.currentSaleDate)}`)
  } else if (listing.auctionWindow) {
    parts.push(listing.auctionWindow)
  }

  if (listing.distressRecordedAt) {
    parts.push(`Recorded ${formatDisplayDate(listing.distressRecordedAt)}`)
  } else if (listing.originalSaleDate && listing.originalSaleDate !== listing.currentSaleDate) {
    parts.push(`Originally ${formatDisplayDate(listing.originalSaleDate)}`)
  }

  return parts.join(" | ") || "Timeline refreshes automatically"
}

function distressChipClasses(type?: string) {
  const normalized = String(type ?? "").toLowerCase()
  if (normalized.includes("pre-foreclosure")) {
    return "border-sky-500/20 bg-sky-500/10 text-sky-100"
  }
  if (normalized.includes("foreclosure")) {
    return "border-amber-500/20 bg-amber-500/10 text-amber-100"
  }
  return "border-white/10 bg-white/[0.05] text-white/80"
}

function dtsChipClasses(days?: number | null) {
  if (typeof days !== "number") {
    return "border-white/10 bg-white/[0.05] text-white/80"
  }
  if (days <= 7) {
    return "border-red-500/20 bg-red-500/10 text-red-100"
  }
  if (days <= 21) {
    return "border-amber-500/20 bg-amber-500/10 text-amber-100"
  }
  return "border-emerald-500/20 bg-emerald-500/10 text-emerald-100"
}

function validationChipClasses(value?: VaultValidationOutcome) {
  if (value === "validated_execution_path") {
    return "border-emerald-500/20 bg-emerald-500/10 text-emerald-100"
  }
  if (value === "needs_more_info" || !value) {
    return "border-amber-500/20 bg-amber-500/10 text-amber-100"
  }
  return "border-red-500/20 bg-red-500/10 text-red-100"
}

function laneChipClasses(value?: VaultExecutionLane) {
  if (value === "borrower_side") {
    return "border-sky-500/20 bg-sky-500/10 text-sky-100"
  }
  if (value === "lender_trustee") {
    return "border-indigo-500/20 bg-indigo-500/10 text-indigo-100"
  }
  if (value === "auction_only" || value === "mixed") {
    return "border-white/10 bg-white/[0.07] text-white/88"
  }
  return "border-white/10 bg-white/[0.05] text-white/70"
}

function emphasisCardClasses(kind: "urgent" | "watch" | "ready" | "neutral") {
  if (kind === "urgent") {
    return "border-red-500/20 bg-red-500/10"
  }
  if (kind === "watch") {
    return "border-amber-500/20 bg-amber-500/10"
  }
  if (kind === "ready") {
    return "border-emerald-500/20 bg-emerald-500/10"
  }
  return "border-white/10 bg-white/[0.04]"
}

function feedbackButtonClasses(kind: "positive" | "watch" | "caution" | "danger" | "neutral") {
  if (kind === "positive") {
    return "border-emerald-500/20 bg-emerald-500/12 text-emerald-50 hover:border-emerald-400/30 hover:bg-emerald-500/18"
  }
  if (kind === "watch") {
    return "border-amber-500/20 bg-amber-500/12 text-amber-50 hover:border-amber-400/30 hover:bg-amber-500/18"
  }
  if (kind === "caution") {
    return "border-orange-500/20 bg-orange-500/12 text-orange-50 hover:border-orange-400/30 hover:bg-orange-500/18"
  }
  if (kind === "danger") {
    return "border-red-500/20 bg-red-500/12 text-red-50 hover:border-red-400/30 hover:bg-red-500/18"
  }
  return "border-white/10 bg-white/5 text-white/82 hover:border-white/20 hover:bg-white/10"
}

function reviewStateMessage(state: PursuitState) {
  if (state.routingState === "open") {
    return "Review is open. Open the packet, then request a controlled review path if you want to work the file."
  }
  if (state.routingState === "in_discussion") {
    return `Review is already in discussion with ${state.requestCount} active request${
      state.requestCount === 1 ? "" : "s"
    }. FALCO still controls next-step routing.`
  }
  if (state.routingState === "reserved" && state.reservedByCurrentUser) {
    return "This listing is currently reserved to your approved vault email."
  }
  if (state.routingState === "reserved") {
    return "This listing is currently reserved through another active FALCO routing path."
  }
  return "This listing is closed for further review routing."
}

function formatMoney(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Unavailable"
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value)
}

export default function VaultListingPage() {
  const { slug } = useParams<{ slug: string }>()
  return <VaultListingContent key={slug} slug={slug} />
}

function VaultListingContent({ slug }: { slug: string }) {
  const router = useRouter()
  const [requests] = useState(createVaultRequests)
  useEffect(() => () => requests.cancelAll(), [requests])
  const [loggingOut, setLoggingOut] = useState(false)
  const [listing, setListing] = useState<VaultListing | null>(null)
  const [loadError, setLoadError] = useState("")

  const [approved, setApproved] = useState(false)
  const [approvedEmail, setApprovedEmail] = useState("")
  const [emailCheck, setEmailCheck] = useState("")
  const [approvalSubmitting, setApprovalSubmitting] = useState(false)
  const [approvalError, setApprovalError] = useState("")
  const [approvalNotice, setApprovalNotice] = useState("")

  const [accepted, setAccepted] = useState(false)
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [ndaAccepted, setNdaAccepted] = useState(false)
  const [nonCircAccepted, setNonCircAccepted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")

  const [pursuitMessage, setPursuitMessage] = useState("")
  const [pursuitSubmitting, setPursuitSubmitting] = useState(false)
  const [pursuitError, setPursuitError] = useState("")
  const [pursuitSuccess, setPursuitSuccess] = useState("")
  const [pursuitState, setPursuitState] = useState<PursuitState>({
    routingState: "open",
    requestCount: 0,
    reservedByCurrentUser: false,
    hasRequestedByCurrentUser: false,
  })
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false)
  const [feedbackError, setFeedbackError] = useState("")
  const [feedbackSuccess, setFeedbackSuccess] = useState("")
  const [feedbackNote, setFeedbackNote] = useState("")
  const [feedbackLane, setFeedbackLane] = useState<VaultExecutionLane>("unclear")
  const [feedbackSignals, setFeedbackSignals] = useState<VaultOperatorFeedbackSignal[]>([])
  const [feedbackContactAttempted, setFeedbackContactAttempted] = useState(false)
  const [feedbackRecord, setFeedbackRecord] = useState<PartnerFeedbackRecord | null>(null)
  const [feedbackSummary, setFeedbackSummary] = useState<PartnerFeedbackSummary | null>(null)

  const revokeApproval = () => {
    requests.cancelAll()
    setApproved(false)
    setApprovedEmail("")
    setAccepted(false)
    setListing(null)
    setApprovalSubmitting(false)
    setSubmitting(false)
    setFeedbackSubmitting(false)
    setPursuitSubmitting(false)
  }

  const sessionRead = useVaultRead(requests, "session", "/api/access/session", true, ({ ok, data }) => {
    if (!ok || !data.ok || !data.approved || !data.email) return
    const sessionEmail = data.email.trim()
    if (!sessionEmail) return
    setApproved(true)
    setApprovedEmail(sessionEmail)
    setEmail(sessionEmail)
    setEmailCheck(sessionEmail)
  })
  const listingRead = useVaultRead(requests, "listing", `/api/vault/listing?slug=${encodeURIComponent(slug)}`, approved, ({ ok, status, data }) => {
    if (status === 401) { revokeApproval(); return }
    setListing(ok && data.ok ? data.listing ?? null : null)
    setLoadError(ok && data.ok ? "" : data.error || "Unable to load vault listing.")
  })
  const pursuitRead = useVaultRead(requests, "pursuit", `/api/vault/pursuit?slug=${encodeURIComponent(slug)}`, approved, ({ ok, status, data }) => {
    if (status === 401) { revokeApproval(); return }
    if (!ok || !data.ok) { setPursuitError(data.error || "Unable to load review routing."); return }
    setPursuitError("")
    setPursuitState({
      routingState: data.routingState || "open",
      requestCount: Number(data.requestCount || 0),
      reservedByCurrentUser: Boolean(data.reservedByCurrentUser),
      hasRequestedByCurrentUser: Boolean(data.hasRequestedByCurrentUser),
    })
  })
  const feedbackRead = useVaultRead(requests, "feedback", `/api/vault/feedback?slug=${encodeURIComponent(slug)}`, approved && accepted, ({ ok, status, data }) => {
    if (status === 401) { revokeApproval(); return }
    if (status === 403) {
      requests.cancel("acceptance")
      setAccepted(false)
      return
    }
    if (!ok || !data.ok) { setFeedbackError(data.error || "Unable to load partner feedback."); return }
    const record = data.record ?? null
    setFeedbackError("")
    setFeedbackRecord(record)
    setFeedbackSummary(data.summary ?? null)
    setFeedbackNote(record?.note ?? "")
    setFeedbackLane(record?.executionLane ?? listing?.executionLane ?? "unclear")
    setFeedbackSignals(record?.feedbackSignals ?? [])
    setFeedbackContactAttempted(record?.contactAttempted === true)
  })
  const acceptanceRead = useVaultRead(requests, "acceptance", `/api/vault/acceptance?slug=${encodeURIComponent(slug)}`, approved, ({ ok, status, data }) => {
    if (status === 401) { revokeApproval(); return }
    if (!ok || !data.ok || !data.accepted) {
      requests.cancel("feedback")
      setAccepted(false)
      return
    }
    setAccepted(true)
    feedbackRead.reload()
  })
  const loading = sessionRead.loading || listingRead.loading || loggingOut
  const pursuitLoading = pursuitRead.loading
  const feedbackLoading = feedbackRead.loading

  const handleLogout = async () => {
    // Revoke locally before the logout request; in-flight reads cannot restore access.
    setLoggingOut(true)
    sessionRead.cancel()
    revokeApproval()
    const job = requests.start("logout", "/api/access/logout", { method: "POST" })
    await job.result
    if (!job.current()) return
    router.replace("/partner-login")
    router.refresh()
  }

  const toggleFeedbackSignal = (signal: VaultOperatorFeedbackSignal) => {
    setFeedbackSignals((current) =>
      current.includes(signal)
        ? current.filter((entry) => entry !== signal)
        : [...current, signal]
    )
  }

  const handleFeedbackAction = async (action: "record" | "clear", outcome?: VaultValidationOutcome) => {
    if (!slug) return

    setFeedbackError("")
    setFeedbackSuccess("")

    feedbackRead.cancel()
    let current = () => true
    try {
      setFeedbackSubmitting(true)

      const job = requests.start("feedback-action", "/api/vault/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action,
          listingSlug: slug,
          partnerName: fullName || approvedEmail,
          outcome,
          executionLane: feedbackLane,
          note: feedbackNote,
          feedbackSignals,
          contactAttempted: feedbackContactAttempted,
          context: {
            county: listing?.county ?? "",
            distressType: listing?.distressType ?? "",
            contactPathQuality: listing?.contactPathQuality ?? "",
            controlParty: listing?.controlParty ?? "",
            ownerAgency: listing?.ownerAgency ?? "",
            interventionWindow: listing?.interventionWindow ?? "",
            lenderControlIntensity: listing?.lenderControlIntensity ?? "",
            influenceability: listing?.influenceability ?? "",
            executionPosture: listing?.executionPosture ?? "",
            workabilityBand: listing?.workabilityBand ?? "",
            sourceLeadKey: listing?.sourceLeadKey ?? "",
          },
        }),
      })

      current = job.current
      const res = await job.result
      if (!current()) return
      const data = res.data
      if (res.status === 401) { revokeApproval(); return }

      if (!res.ok || !data?.ok) {
        setFeedbackError(data?.error || "Unable to save partner feedback.")
        return
      }

      const nextRecord = (data.record ?? null) as PartnerFeedbackRecord | null
      setFeedbackRecord(nextRecord)
      setFeedbackSummary((data.summary ?? null) as PartnerFeedbackSummary | null)

      if (action === "clear") {
        setFeedbackNote("")
        setFeedbackLane(listing?.executionLane ?? "unclear")
        setFeedbackSignals([])
        setFeedbackContactAttempted(false)
        setFeedbackSuccess("Partner feedback cleared.")
      } else {
        setFeedbackNote(nextRecord?.note ?? feedbackNote)
        setFeedbackLane(nextRecord?.executionLane ?? feedbackLane)
        setFeedbackSignals(nextRecord?.feedbackSignals ?? feedbackSignals)
        setFeedbackContactAttempted(nextRecord?.contactAttempted === true)
        setFeedbackSuccess("Partner feedback recorded.")
      }
    } catch {
      if (!current()) return
      setFeedbackError("Unable to save partner feedback.")
    } finally {
      if (current()) setFeedbackSubmitting(false)
    }
  }

  const handleApprovalCheck = async () => {
    setApprovalError("")
    setApprovalNotice("")

    if (!emailCheck.trim()) {
      setApprovalError("Approved email is required.")
      return
    }

    sessionRead.cancel()
    let current = () => true
    try {
      setApprovalSubmitting(true)

      const job = requests.start("approval", "/api/access/check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: emailCheck,
        }),
      })

      current = job.current
      const res = await job.result
      if (!current()) return
      const data = res.data
      if (res.status === 401) { revokeApproval(); return }

      if (!res.ok || !data?.ok) {
        setApprovalError(data?.error || "Unable to send vault login link.")
        return
      }

      if (data?.approved) {
        setApproved(true)
        setApprovedEmail(data.email || emailCheck)
        setEmail(data.email || emailCheck)
        setApprovalNotice("")
        setSuccess("")
        listingRead.reload()
        pursuitRead.reload()
        acceptanceRead.reload()
        return
      }

      if (!data?.sent) {
        setApprovalError(data?.error || "Unable to send vault login link.")
        return
      }

      setApprovalNotice(
        data?.message ||
          "If that email is approved for vault access, a secure login link has been sent."
      )
    } catch {
      if (!current()) return
      setApprovalError("Unable to send vault login link.")
    } finally {
      if (current()) setApprovalSubmitting(false)
    }
  }

  const handleAccept = async () => {
    setError("")
    setSuccess("")

    if (!fullName.trim() || !email.trim()) {
      setError("Full name and email are required.")
      return
    }

    if (!ndaAccepted || !nonCircAccepted) {
      setError("You must accept both the NDA and non-circumvention terms.")
      return
    }

    acceptanceRead.cancel()
    feedbackRead.cancel()
    let current = () => true
    try {
      setSubmitting(true)

      const job = requests.start("accept", "/api/vault/accept", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          listingSlug: slug,
          fullName,
          email,
          ndaAccepted,
          nonCircAccepted,
        }),
      })

      current = job.current
      const res = await job.result
      if (!current()) return
      const data = res.data
      if (res.status === 401) { revokeApproval(); return }

      if (!res.ok || !data?.ok) {
        setError(data?.error || "Unable to record acceptance.")
        return
      }

      setSuccess("Acceptance recorded.")
      acceptanceRead.reload()
      pursuitRead.reload()
    } catch {
      if (!current()) return
      setError("Unable to record acceptance.")
    } finally {
      if (current()) setSubmitting(false)
    }
  }

  const handlePursuitRequest = async () => {
    setPursuitError("")
    setPursuitSuccess("")

    pursuitRead.cancel()
    let current = () => true
    try {
      setPursuitSubmitting(true)

      const job = requests.start("pursuit-action", "/api/vault/pursuit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          listingSlug: slug,
          fullName: fullName || approvedEmail,
          message: pursuitMessage,
        }),
      })

      current = job.current
      const res = await job.result
      if (!current()) return
      const data = res.data
      if (res.status === 401) { revokeApproval(); return }

      if (!res.ok || !data?.ok) {
        setPursuitError(data?.error || "Unable to submit pursuit request.")
        return
      }

      setPursuitSuccess("Pursuit request submitted. FALCO will control routing from here.")
      pursuitRead.reload()
    } catch {
      if (!current()) return
      setPursuitError("Unable to submit pursuit request.")
    } finally {
      if (current()) setPursuitSubmitting(false)
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-black px-6 py-16 text-white md:px-10">
        <div className="mx-auto max-w-4xl rounded-[28px] border border-white/10 bg-white/[0.045] p-8 text-sm text-white/60">
          Loading listing...
        </div>
      </main>
    )
  }

  if (loadError || !listing) {
    return (
      <main className="min-h-screen bg-black px-6 py-16 text-white md:px-10">
        <div className="mx-auto max-w-4xl rounded-[28px] border border-white/10 bg-white/[0.045] p-8">
          <div className="text-2xl font-semibold text-white">Vault Listing</div>
          <div className="mt-4 text-sm text-white/60">
            {loadError || "Listing not found."}
          </div>
          <div className="mt-6">
            <Link
              href="/vault"
              className="inline-flex items-center justify-center rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm text-white/80 transition hover:border-white/25 hover:bg-white/10"
            >
              Back to Vault
            </Link>
          </div>
        </div>
      </main>
    )
  }

  const packetBlockedByRouting =
    pursuitState.routingState === "closed" ||
    (pursuitState.routingState === "reserved" && !pursuitState.reservedByCurrentUser)
  const criticalDataIssues = listing.dataNotes ?? []

  return (
    <main className="min-h-screen bg-black text-white">
      <div className="absolute inset-0 -z-20 bg-black" />
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.14),transparent_24%),linear-gradient(to_bottom,rgba(255,255,255,0.03),transparent_16%,transparent_82%,rgba(255,255,255,0.02))]" />

      <header className="border-b border-white/10 bg-black/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4 md:px-10">
          <Link href="/" className="text-sm font-semibold tracking-[0.28em] text-white">
            FALCO
          </Link>

          <div className="flex items-center gap-6">
            <Link href="/vault" className="text-sm text-white/65 transition hover:text-white">
              Back to Vault
            </Link>
            {approved ? (
              <button
                onClick={handleLogout}
                className="text-sm text-white/65 transition hover:text-white"
              >
                Sign Out
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {!approved ? (
        <section className="mx-auto max-w-4xl px-6 pb-24 pt-16 md:px-10 md:pt-24">
          <div className="rounded-[32px] border border-white/10 bg-white/[0.045] p-8 shadow-[0_35px_120px_rgba(0,0,0,0.65)] md:p-10">
            <div className="falco-accent-pill inline-flex rounded-full border px-4 py-2 text-xs uppercase tracking-[0.22em]">
              Approved Access Required
            </div>

            <h1 className="mt-6 text-4xl font-semibold leading-tight tracking-[-0.04em] md:text-5xl">
              Verify your approved vault email.
            </h1>

            <p className="mt-6 max-w-3xl text-base leading-7 text-white/68 md:text-lg">
              This listing is available only to users whose access request has been approved.
              Verify your approved email first. After approval is confirmed, you will still
              need to accept the NDA and non-circumvention terms before entering the listing.
            </p>

            <div className="mt-8 grid gap-4">
              <div>
                <label className="mb-2 block text-sm text-white/70">Approved Email</label>
                <input
                  value={emailCheck}
                  onChange={(e) => setEmailCheck(e.target.value)}
                  type="email"
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none placeholder:text-white/30"
                  placeholder="you@firm.com"
                />
              </div>
            </div>

            {approvalError ? (
              <div className="mt-6 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {approvalError}
              </div>
            ) : null}

            {approvalNotice ? (
              <div className="falco-accent-surface mt-6 rounded-xl border px-4 py-3 text-sm">
                {approvalNotice}
              </div>
            ) : null}

            <div className="mt-8 flex flex-col gap-4 sm:flex-row">
              <button
                onClick={handleApprovalCheck}
                disabled={approvalSubmitting}
                className="falco-accent-button inline-flex items-center justify-center rounded-xl px-6 py-3.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
              >
                {approvalSubmitting ? "Sending..." : "Email Login Link"}
              </button>
            </div>
          </div>
        </section>
      ) : !accepted ? (
        <section className="mx-auto max-w-5xl px-6 pb-24 pt-16 md:px-10 md:pt-24">
          <div className="rounded-[32px] border border-white/10 bg-white/[0.045] p-8 shadow-[0_35px_120px_rgba(0,0,0,0.65)] md:p-10">
            <div className="falco-accent-pill inline-flex rounded-full border px-4 py-2 text-xs uppercase tracking-[0.22em]">
              Restricted Listing
            </div>

            <h1 className="mt-6 text-4xl font-semibold leading-tight tracking-[-0.04em] md:text-5xl">
              NDA and non-circumvention acceptance required.
            </h1>

            <p className="mt-6 max-w-4xl text-base leading-7 text-white/68 md:text-lg">
              Approved access has been verified for <span className="text-white">{approvedEmail}</span>.
              This screened opportunity is confidential. Access to the listing, packet, and review path is restricted
              to users who agree not to disclose, distribute, bypass, or circumvent FALCO, its partners, or the
              origin of the opportunity. Final execution viability remains subject to licensed/operator validation.
            </p>

            <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Screening Status</div>
                <div className={`mt-2 text-sm font-medium ${readinessClasses(listing.auctionReadiness)}`}>
                  {listing.validationOutcome ? validationOutcomeCopy(listing.validationOutcome) : readinessLabel(listing.auctionReadiness)}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Equity Band</div>
                <div className="mt-2 text-sm font-medium text-white/82">{listing.equityBand || "-"}</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Days Until Scheduled Sale</div>
                <div className="mt-2 text-sm font-medium text-white/82">{liveDtsDays(listing) ?? "-"}</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Mortgage Lender</div>
                <div className="mt-2 text-sm font-medium text-white/82">{listing.mortgageLender || "Unavailable"}</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Orig. Loan Amount</div>
                <div className="mt-2 text-sm font-medium text-white/82">{formatMoney(listing.mortgageAmount)}</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Review Stage</div>
                <div className="mt-2 text-sm font-medium text-white/82">
                  {listing.executionLane ? executionLaneCopy(listing.executionLane) : routingStateCopy(pursuitState.routingState)}
                </div>
              </div>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-2">
              <div className="rounded-[24px] border border-white/10 bg-white/[0.035] p-6">
                <div className="text-xs uppercase tracking-[0.24em] text-white/45">NDA</div>
                <ul className="mt-4 space-y-3 text-sm leading-7 text-white/68">
                  <li>Listing details are confidential.</li>
                  <li>Packet contents may not be shared without permission.</li>
                  <li>Information is for evaluation only.</li>
                  <li>Unauthorized disclosure is prohibited.</li>
                </ul>
              </div>

              <div className="rounded-[24px] border border-white/10 bg-white/[0.035] p-6">
                <div className="text-xs uppercase tracking-[0.24em] text-white/45">Non-Circumvention</div>
                <ul className="mt-4 space-y-3 text-sm leading-7 text-white/68">
                  <li>You may not bypass FALCO or its partners.</li>
                  <li>You may not contact deal parties to cut out FALCO.</li>
                  <li>You may not replicate or redistribute the opportunity.</li>
                  <li>All access is subject to FALCO-controlled routing.</li>
                </ul>
              </div>
            </div>

            <div className="mt-8 rounded-[24px] border border-white/10 bg-white/[0.035] p-6">
              <div className="text-xs uppercase tracking-[0.24em] text-white/45">
                Commercial Handling
              </div>
              <p className="mt-4 text-sm leading-7 text-white/68">
                By entering this listing, you acknowledge that any FALCO-originated opportunity
                introduced or routed through the FALCO / Peregrine channel remains protected.
                Commercial participation, referral handling, and execution-side economics are governed
                through the applicable licensed/operator agreement and the final execution structure.
              </p>
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm text-white/70">Full Name</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none placeholder:text-white/30"
                  placeholder="Your full legal name"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm text-white/70">Email</label>
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none placeholder:text-white/30"
                  placeholder="you@firm.com"
                  type="email"
                />
              </div>
            </div>

            <div className="mt-8 rounded-[24px] border border-white/10 bg-white/[0.035] p-6">
              <div className="space-y-4 text-sm text-white/68">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={ndaAccepted}
                    onChange={(e) => setNdaAccepted(e.target.checked)}
                    className="mt-1"
                  />
                  <span>I have read and agree to the confidentiality and non-disclosure restrictions.</span>
                </label>

                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={nonCircAccepted}
                    onChange={(e) => setNonCircAccepted(e.target.checked)}
                    className="mt-1"
                  />
                  <span>
                    I agree not to bypass, circumvent, or cut out FALCO, Peregrine Realty Group,
                    or their partners in connection with this opportunity, and I acknowledge the
                    protected commercial handling structure described above.
                  </span>
                </label>
              </div>
            </div>

            {error ? (
              <div className="mt-6 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {error}
              </div>
            ) : null}

            {success ? (
              <div className="falco-accent-surface mt-6 rounded-xl border px-4 py-3 text-sm">
                {success}
              </div>
            ) : null}

            <div className="mt-8 flex flex-col gap-4 sm:flex-row">
              <button
                onClick={handleAccept}
                disabled={submitting}
                className="falco-accent-button inline-flex items-center justify-center rounded-xl px-6 py-3.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Recording Acceptance..." : "Accept and Enter Listing"}
              </button>

              <Link
                href="/request-access"
                className="falco-accent-button-secondary inline-flex items-center justify-center rounded-xl border px-6 py-3.5 text-sm font-semibold transition"
              >
                Request Formal Access
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <section className="mx-auto max-w-[1500px] px-6 pb-24 pt-16 md:px-10 md:pt-24">
          <div className="grid gap-10 lg:grid-cols-[1fr_1.02fr]">
            <div>
              <div className="falco-accent-pill inline-flex rounded-full border px-4 py-2 text-xs uppercase tracking-[0.22em]">
                Confidential Operator Review
              </div>

              <h1 className="mt-6 text-4xl font-semibold leading-tight tracking-[-0.04em] md:text-6xl">
                {listing.title}
              </h1>

              <p className="mt-6 max-w-2xl text-base leading-7 text-white/68 md:text-lg">
                {listing.summary}
              </p>

              <div className="mt-6 flex flex-wrap gap-3 text-sm">
                <div className={`rounded-full border px-4 py-2 ${distressChipClasses(listing.distressType)}`}>
                  {listing.distressType}
                </div>
                <div className={`rounded-full border px-4 py-2 ${dtsChipClasses(liveDtsDays(listing))}`}>
                  {detailValue(liveDtsDays(listing))} Days To Sale
                </div>
                <div className={`rounded-full border px-4 py-2 ${validationChipClasses(listing.validationOutcome)}`}>
                  {validationOutcomeCopy(listing.validationOutcome)}
                </div>
                <div className={`rounded-full border px-4 py-2 ${laneChipClasses(listing.executionLane)}`}>
                  {executionLaneCopy(listing.executionLane)}
                </div>
              </div>

              {/* ── TIMING + CONTACT + DEBT (the 3 things that matter most) ── */}
              <div className="mt-8 rounded-[28px] border border-white/10 bg-white/[0.03] p-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs uppercase tracking-[0.22em] text-white/45">Decision Summary</div>
                  <div className="text-xs uppercase tracking-[0.18em] text-white/35">Yes / No read</div>
                </div>
                <div className="mt-5 grid gap-4 lg:grid-cols-3">
                  <div className={`rounded-2xl border p-5 ${dtsChipClasses(liveDtsDays(listing))}`}>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/55">Sale Window</div>
                    <div className="mt-2 text-2xl font-semibold text-current">
                      {refreshedSaleWindowHeadline(listing)}
                    </div>
                    <div className="mt-2 text-sm text-current/80">{refreshedSaleWindowDetail(listing)}</div>
                  </div>
                  <div
                    className={`rounded-2xl border p-5 ${
                      listing.contactReady
                        ? emphasisCardClasses("ready")
                        : emphasisCardClasses("watch")
                    }`}
                  >
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/45">Contact Path</div>
                    <div className="mt-2 text-lg font-semibold text-white">
                      {listing.contactPathQuality || (listing.contactReady ? "Available" : "Thin")}
                    </div>
                    <div className="mt-2 text-sm text-white/62">
                      {listing.controlParty ? `Control: ${listing.controlParty}` : ""}
                    </div>
                  </div>
                  <div className={`rounded-2xl border p-5 ${emphasisCardClasses("neutral")}`}>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/45">Debt Picture</div>
                    <div className="mt-2 text-lg font-semibold text-white">{detailValue(listing.debtConfidence)}</div>
                    <div className="mt-2 text-sm text-white/62">{detailValue(listing.mortgageLender)} &middot; {formatMoney(listing.mortgageAmount)}</div>
                  </div>
                </div>
              </div>

              {/* ── WHO TO CALL ── */}
              <div className="mt-8 rounded-[28px] border border-white/10 bg-white/[0.035] p-7">
                <div className="text-xs uppercase tracking-[0.22em] text-white/45">Contact</div>
                <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Owner Name</div>
                    <div className="mt-2 text-base font-medium text-white">{detailValue(listing.ownerName)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Owner Phone</div>
                    <div className="mt-2 text-base font-medium text-white">{detailValue(listing.ownerPhonePrimary)}</div>
                    {listing.ownerPhoneSecondary ? (
                      <div className="mt-1 text-sm text-white/60">Alt: {listing.ownerPhoneSecondary}</div>
                    ) : null}
                    {listing.ownerPhoneDncStatus ? (
                      <div className={`mt-1 text-xs uppercase tracking-[0.14em] ${listing.ownerPhoneDncStatus === "CLEAR" ? "text-emerald-300" : listing.ownerPhoneDncStatus === "DNC" ? "text-red-300" : "text-amber-300"}`}>
                        DNC: {listing.ownerPhoneDncStatus}
                      </div>
                    ) : null}
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Owner Mailing</div>
                    <div className="mt-2 text-sm text-white/80">{detailValue(listing.ownerMail)}</div>
                  </div>
                  {listing.saleControllerName ? (
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Sale Controller</div>
                      <div className="mt-2 text-sm text-white/80">{listing.saleControllerName}</div>
                      {listing.saleControllerPhonePrimary ? (
                        <div className="mt-1 text-sm text-white/60">{listing.saleControllerPhonePrimary}</div>
                      ) : null}
                    </div>
                  ) : null}
                  {listing.trusteePhonePublic ? (
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Trustee Phone</div>
                      <div className="mt-2 text-sm text-white/80">{listing.trusteePhonePublic}</div>
                    </div>
                  ) : null}
                  {listing.noticePhone ? (
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Notice Phone</div>
                      <div className="mt-2 text-sm text-white/80">{listing.noticePhone}</div>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* ── WHAT'S THE PLAY ── */}
              <div className="mt-8 rounded-[28px] border border-emerald-400/14 bg-[linear-gradient(180deg,rgba(16,185,129,0.04),rgba(255,255,255,0.02))] p-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs uppercase tracking-[0.22em] text-emerald-300/80">Suggested Play</div>
                  {listing.suggestedLaneConfidence ? (
                    <div className={`rounded-full border px-3 py-1 text-[11px] uppercase tracking-[0.14em] ${listing.suggestedLaneConfidence === "HIGH" ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-200" : "border-amber-500/20 bg-amber-500/10 text-amber-200"}`}>
                      {listing.suggestedLaneConfidence} confidence
                    </div>
                  ) : null}
                </div>
                <div className="mt-4 text-xl font-semibold text-white">
                  {listing.suggestedExecutionLane ? executionLaneCopy(listing.suggestedExecutionLane as VaultExecutionLane) : "Not yet determined"}
                </div>
                <div className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Execution Posture</div>
                    <div className="mt-1 text-sm text-white/80">{detailValue(listing.executionPosture)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Owner Agency</div>
                    <div className="mt-1 text-sm text-white/80">{detailValue(listing.ownerAgency)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Intervention Window</div>
                    <div className="mt-1 text-sm text-white/80">{detailValue(listing.interventionWindow)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Lender Control</div>
                    <div className="mt-1 text-sm text-white/80">{detailValue(listing.lenderControlIntensity)}</div>
                  </div>
                </div>
                {listing.suggestedLaneReasons?.length ? (
                  <ul className="mt-4 space-y-1 text-sm leading-6 text-white/62">
                    {listing.suggestedLaneReasons.map((reason, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/50" />
                        {reason}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              {/* ── PROPERTY ── */}
              <div className="mt-8 rounded-[28px] border border-white/10 bg-white/[0.035] p-7">
                <div className="text-xs uppercase tracking-[0.22em] text-white/45">Property</div>
                <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Market</div>
                    <div className="mt-2 text-base font-medium text-white">{detailValue(listing.market)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Year Built</div>
                    <div className="mt-2 text-base font-medium text-white">{listing.yearBuilt ? String(listing.yearBuilt) : "Unavailable"}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Sq Ft</div>
                    <div className="mt-2 text-base font-medium text-white">{listing.buildingAreaSqft ? listing.buildingAreaSqft.toLocaleString() : "Unavailable"}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Beds / Baths</div>
                    <div className="mt-2 text-base font-medium text-white">
                      {listing.beds != null || listing.baths != null
                        ? `${listing.beds ?? "?"} / ${listing.baths ?? "?"}`
                        : "Unavailable"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Equity Band</div>
                    <div className="mt-2 text-base font-medium text-white">{detailValue(listing.equityBand)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Parcel / APN</div>
                    <div className="mt-2 text-sm text-white/80">{detailValue(listing.propertyIdentifier)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Last Transfer</div>
                    <div className="mt-2 text-sm text-white/80">{listing.lastSaleDate ? formatDisplayDate(listing.lastSaleDate) : "Unavailable"}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Recorded Date</div>
                    <div className="mt-2 text-sm text-white/80">
                      {listing.distressRecordedAt
                        ? formatDisplayDate(listing.distressRecordedAt)
                        : detailValue(listing.originalSaleDate)}
                    </div>
                  </div>
                </div>
              </div>

              {/* ── DEBT DETAIL ── */}
              <div className="mt-8 rounded-[28px] border border-white/10 bg-white/[0.035] p-7">
                <div className="text-xs uppercase tracking-[0.22em] text-white/45">Debt Record</div>
                <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Current Lender</div>
                    <div className="mt-2 text-base font-medium text-white">{detailValue(listing.mortgageLender)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Original Loan</div>
                    <div className="mt-2 text-base font-medium text-white">{formatMoney(listing.mortgageAmount)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Mortgage Date</div>
                    <div className="mt-2 text-sm text-white/80">{listing.mortgageDate ? formatDisplayDate(listing.mortgageDate) : listing.mortgageCurrentDate ? formatDisplayDate(listing.mortgageCurrentDate) : "Unavailable"}</div>
                  </div>
                  {listing.mortgageOriginalLender && listing.mortgageOriginalLender !== listing.mortgageLender ? (
                    <div>
                      <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Original Lender</div>
                      <div className="mt-2 text-sm text-white/80">{listing.mortgageOriginalLender}</div>
                    </div>
                  ) : null}
                  {listing.mortgageNoticeHolder ? (
                    <div className="sm:col-span-2">
                      <div className="text-[11px] uppercase tracking-[0.22em] text-white/40">Notice Holder</div>
                      <div className="mt-2 text-sm text-white/80">{listing.mortgageNoticeHolder}</div>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* ── FALCO ASSESSMENT ── */}
              {criticalDataIssues.length > 0 || listing.dataNotes?.length ? (
                <div className="mt-6 rounded-[24px] border border-white/10 bg-white/[0.03] p-6">
                  <div className="text-xs uppercase tracking-[0.22em] text-white/45">FALCO Assessment</div>
                  {listing.dataNotes?.length ? (
                    <ul className="mt-3 space-y-1 text-sm leading-6 text-white/68">
                      {listing.dataNotes.map((note, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-white/30" />
                          {note}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {criticalDataIssues.length > 0 ? (
                    <div className="mt-3 text-sm text-amber-200">{criticalDataIssues.join(" + ")}</div>
                  ) : null}
                  {listing.validationNote ? (
                    <div className="mt-3 text-sm text-white/82">Note: {listing.validationNote}</div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="rounded-[32px] border border-white/10 bg-white/[0.045] p-8 shadow-[0_35px_120px_rgba(0,0,0,0.65)]">
              <div className="text-xs uppercase tracking-[0.24em] text-white/45">Review Actions</div>

              <div className="mt-6 space-y-3 text-sm leading-7 text-white/68">
                <p>Open the packet first, then decide whether you want FALCO to route the file toward your channel.</p>
                <p className="text-white/52">{listing.publicTeaser}</p>
              </div>

              <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.035] p-5 text-sm text-white/72">
                {reviewStateMessage(pursuitState)}
              </div>

              <div className="mt-8 grid gap-4 md:grid-cols-2">
                {packetBlockedByRouting ? (
                  <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.02] px-5 py-4 text-sm text-white/45">
                    <span>{listing.packetLabel}</span>
                    <span>Unavailable</span>
                  </div>
                ) : (
                  <a
                    href={listing.packetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="falco-accent-button flex items-center justify-between rounded-2xl border px-5 py-4 text-sm font-semibold transition"
                  >
                    <span>Open Packet</span>
                    <span className="text-emerald-950/55">&gt;</span>
                  </a>
                )}

                <a
                  href="mailto:falco@falco.llc?subject=Falco%20Vault%20Listing%20Inquiry"
                  className="falco-accent-button-secondary flex items-center justify-between rounded-2xl border px-5 py-4 text-sm font-semibold transition"
                >
                  <span>Email FALCO</span>
                  <span className="text-emerald-100/70">&gt;</span>
                </a>
              </div>

              <div className="mt-8 rounded-[28px] border border-white/10 bg-white/[0.035] p-6">
                <div className="text-xs uppercase tracking-[0.22em] text-white/45">Request Review Path</div>
                <p className="mt-3 text-sm leading-7 text-white/68">
                  If you want FALCO to route this listing toward your channel for execution review, submit a request below.
                </p>

                <textarea
                  value={pursuitMessage}
                  onChange={(e) => setPursuitMessage(e.target.value)}
                  className="mt-4 min-h-[110px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none placeholder:text-white/30"
                  placeholder="Optional: note channel fit, buyer profile, control-path view, or intended execution lane."
                  disabled={pursuitSubmitting || packetBlockedByRouting || pursuitState.hasRequestedByCurrentUser}
                />

                {pursuitError ? (
                  <div className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                    {pursuitError}
                  </div>
                ) : null}

                {pursuitSuccess ? (
                  <div className="falco-accent-surface mt-4 rounded-xl border px-4 py-3 text-sm">
                    {pursuitSuccess}
                  </div>
                ) : null}

                <div className="mt-4">
                  <button
                    onClick={handlePursuitRequest}
                    disabled={pursuitLoading || pursuitSubmitting || packetBlockedByRouting || pursuitState.hasRequestedByCurrentUser}
                    className="falco-accent-button inline-flex w-full items-center justify-center rounded-xl border px-5 py-3.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.08] disabled:text-white/40"
                  >
                    {pursuitState.hasRequestedByCurrentUser
                      ? "Pursuit Requested"
                      : pursuitSubmitting
                      ? "Submitting..."
                      : "Request Review Path"}
                  </button>
                </div>

                <div className="mt-8 border-t border-white/10 pt-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="text-xs uppercase tracking-[0.22em] text-white/45">Rate This Listing</div>
                      <p className="mt-3 max-w-xl text-sm leading-7 text-white/68">
                        Give a quick operator read.
                      </p>
                    </div>
                    {feedbackRecord ? (
                      <div className="falco-accent-pill rounded-full border px-3 py-1 text-xs uppercase tracking-[0.18em]">
                        Saved: {feedbackOutcomeActionCopy(feedbackRecord.outcome)}
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <button
                      onClick={() => handleFeedbackAction("record", "validated_execution_path")}
                      disabled={feedbackLoading || feedbackSubmitting}
                      className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${feedbackButtonClasses("positive")}`}
                    >
                      {feedbackSubmitting ? "Saving..." : "Worth Pursuing"}
                    </button>
                    <button
                      onClick={() => handleFeedbackAction("record", "needs_more_info")}
                      disabled={feedbackLoading || feedbackSubmitting}
                      className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${feedbackButtonClasses("watch")}`}
                    >
                      {feedbackSubmitting ? "Saving..." : "Needs Info"}
                    </button>
                    <button
                      onClick={() => handleFeedbackAction("record", "no_real_control_path")}
                      disabled={feedbackLoading || feedbackSubmitting}
                      className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${feedbackButtonClasses("caution")}`}
                    >
                      {feedbackSubmitting ? "Saving..." : "Too Controlled"}
                    </button>
                    <button
                      onClick={() => handleFeedbackAction("record", "low_leverage")}
                      disabled={feedbackLoading || feedbackSubmitting}
                      className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${feedbackButtonClasses("watch")}`}
                    >
                      {feedbackSubmitting ? "Saving..." : "Too Late"}
                    </button>
                    <button
                      onClick={() => handleFeedbackAction("record", "dead_lead")}
                      disabled={feedbackLoading || feedbackSubmitting}
                      className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${feedbackButtonClasses("danger")}`}
                    >
                      {feedbackSubmitting ? "Saving..." : "Bad Lead"}
                    </button>
                    {feedbackRecord ? (
                      <button
                        onClick={() => handleFeedbackAction("clear")}
                        disabled={feedbackLoading || feedbackSubmitting}
                        className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${feedbackButtonClasses("neutral")}`}
                      >
                        {feedbackSubmitting ? "Saving..." : "Clear Rating"}
                      </button>
                    ) : null}
                  </div>

                  <details className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <summary className="cursor-pointer list-none text-sm font-medium text-white/80">
                      Add Detail
                    </summary>
                    <div className="mt-4 grid gap-3 lg:grid-cols-[220px_1fr]">
                      <select
                        value={feedbackLane}
                        onChange={(event) => setFeedbackLane(event.target.value as VaultExecutionLane)}
                        className="rounded-xl border border-white/10 bg-black px-4 py-3 text-sm text-white outline-none transition focus:border-white/20"
                        disabled={feedbackLoading || feedbackSubmitting}
                      >
                        <option value="unclear">Lane: Unclear</option>
                        <option value="borrower_side">Borrower Side</option>
                        <option value="lender_trustee">Lender / Trustee</option>
                        <option value="auction_only">Auction Only</option>
                        <option value="mixed">Mixed</option>
                      </select>

                      <textarea
                        value={feedbackNote}
                        onChange={(event) => setFeedbackNote(event.target.value)}
                        className="min-h-[96px] rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none placeholder:text-white/30"
                        placeholder="Optional note: what made this workable, too controlled, too late, or unclear."
                        disabled={feedbackLoading || feedbackSubmitting}
                      />
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {FEEDBACK_SIGNAL_OPTIONS.map((signal) => {
                        const active = feedbackSignals.includes(signal)
                        return (
                          <button
                            key={`vault-feedback-${signal}`}
                            type="button"
                            onClick={() => toggleFeedbackSignal(signal)}
                            disabled={feedbackLoading || feedbackSubmitting}
                            className={`rounded-full border px-3 py-1 text-xs transition ${
                              active
                                ? "falco-accent-tab-active"
                                : "border-white/10 bg-white/5 text-white/68 hover:border-white/20 hover:bg-white/10"
                            } disabled:cursor-not-allowed disabled:opacity-60`}
                          >
                            {feedbackSignalCopy(signal)}
                          </button>
                        )
                      })}
                      <label className="ml-auto flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-white/62">
                        <input
                          type="checkbox"
                          checked={feedbackContactAttempted}
                          onChange={(event) => setFeedbackContactAttempted(event.target.checked)}
                          className="h-4 w-4 rounded border-white/20 bg-black"
                          disabled={feedbackLoading || feedbackSubmitting}
                        />
                        Contact Attempted
                      </label>
                    </div>
                  </details>

                  {feedbackSummary?.totalResponses ? (
                    <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm text-white/68">
                      <div>
                        {feedbackSummary.totalResponses} approved partner response
                        {feedbackSummary.totalResponses === 1 ? "" : "s"} recorded on this listing.
                      </div>
                      {feedbackSummary.outcomeCounts.length ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {feedbackSummary.outcomeCounts.map((entry) => (
                            <span
                              key={`outcome-${entry.outcome}`}
                              className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/72"
                            >
                              {feedbackOutcomeActionCopy(entry.outcome)} {entry.count}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {feedbackError ? (
                    <div className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                      {feedbackError}
                    </div>
                  ) : null}

                  {feedbackSuccess ? (
                    <div className="falco-accent-surface mt-4 rounded-xl border px-4 py-3 text-sm">
                      {feedbackSuccess}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </main>
  )
}
