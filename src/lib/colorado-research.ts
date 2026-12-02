// Colorado source identity is explicit: Jefferson county also exists in TN.
// These published NED observations remain research records in this rollout.
export const CO_COUNTIES = ["arapahoe", "jefferson"]
export const CO_SOURCES = ["co_arapahoe_ned", "co_jefferson_ned"]
export const CO_SOURCE_FILTER = `(${CO_SOURCES.join(",")})`
export const CO_PAGE_SIZE = 50

export function coloradoRecord(source: unknown, raw: unknown): boolean {
  const payload = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  // A known source remains held even when its payload is missing or malformed.
  return CO_SOURCES.includes(String(source ?? "")) || payload.state === "CO" && payload.co_public_report === true
}

export function coloradoFilters(params: { county?: string; page?: string }) {
  return {
    county: CO_COUNTIES.includes(params.county ?? "") ? params.county! : "",
    page: /^[1-9]\d{0,3}$/.test(params.page ?? "") ? Number(params.page) : 1,
  }
}

export function publicSourceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url.href : null } catch { return null }
}
