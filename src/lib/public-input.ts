/** Parse whole-dollar amounts without silently truncating malformed input. */
export function parseAmount(value: unknown): number | null {
  if (value == null || value === "") return null
  if (typeof value === "number") {
    if (Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647) return value
    throw new Error("Enter a valid amount in whole dollars.")
  }
  if (typeof value !== "string") throw new Error("Enter a valid amount.")
  const text = value.trim()
  if (!text) return null
  const match = /^\$?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*([km])?$/i.exec(text)
  if (!match) throw new Error("Enter an amount such as 220000, $220,000 or 220k.")
  const amount = Number(match[1].replace(/,/g, "")) * (match[2]?.toLowerCase() === "m" ? 1_000_000 : match[2] ? 1_000 : 1)
  if (!Number.isSafeInteger(amount) || amount > 2_147_483_647) throw new Error("Enter whole dollars up to $2,147,483,647; describe larger assets in the notes.")
  return amount
}

/** Accept only real calendar dates in the API's YYYY-MM-DD format. */
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return y >= 1900 && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

export function parseDays(value: unknown): number | null {
  if (value == null || value === "" || (typeof value === "string" && !value.trim())) return null
  if (!/^\d+$/.test(String(value))) throw new Error("Days to close must be a whole number.")
  const days = Number(value)
  if (days < 1 || days > 3650) throw new Error("Days to close must be between 1 and 3,650.")
  return days
}

export function parseCount(value: unknown): number | null {
  if (value == null || (typeof value === "string" && !value.trim())) return null
  if ((typeof value !== "number" && typeof value !== "string") || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(String(value).trim())) throw new Error("Enter a non-negative whole number, or leave it blank.")
  const count = Number(String(value).replace(/,/g, ""))
  if (!Number.isSafeInteger(count) || count > 2_147_483_647) throw new Error("That number is too large.")
  return count
}
