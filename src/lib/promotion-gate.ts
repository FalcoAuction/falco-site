// The quality bar of /api/cron/auto-promote-staging (its header explains the
// rules), on its own so the daily safety check runs the same code.

export type StagingRow = {
  id: string
  bot_source: string | null
  property_address: string | null
  property_value: number | null
  mortgage_balance: number | null
  phone: string | null
  alternate_phones: unknown
}

function hasUsableAddress(addr: string | null): boolean {
  if (!addr) return false
  return /\d/.test(addr)
}

function hasUsableContact(row: StagingRow): boolean {
  const phoneDigits = (row.phone || "").replace(/\D/g, "")
  if (phoneDigits.length >= 10) return true
  const alt = row.alternate_phones
  if (Array.isArray(alt) && alt.length > 0) return true
  if (typeof alt === "string") {
    try {
      const parsed = JSON.parse(alt)
      if (Array.isArray(parsed) && parsed.length > 0) return true
    } catch {
      // ignore
    }
  }
  return false
}

export function passesQualityGate(row: StagingRow): boolean {
  if (!hasUsableAddress(row.property_address)) return false
  if (!row.property_value || row.property_value <= 0) return false
  if (!row.mortgage_balance || row.mortgage_balance <= 0) return false
  if (!hasUsableContact(row)) return false
  return true
}
