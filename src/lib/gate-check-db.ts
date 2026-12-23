// The in-memory database the daily safety check runs the real gates against.
// It answers only what those gates ask today. Anything it does not understand
// (a new filter, a new table, any write) is recorded in `faults`, and the
// check then reports that it could not run. It never guesses an answer.

import type { SupabaseClient } from "@supabase/supabase-js"

type Row = Record<string, unknown>
export type StandInTables = Record<string, Row[]>
export type StandIn = { client: SupabaseClient; faults: string[] }

const json = (v: unknown) => (v !== null && typeof v === "object" ? JSON.stringify(v) : String(v))

/** `failing`: a table whose every read returns an error, as an outage would. */
export function standInDatabase(tables: StandInTables, failing: string | null = null): StandIn {
  const faults: string[] = []
  const fault = (what: string): never => {
    faults.push(what)
    throw new Error(`Stand-in database: ${what}`)
  }

  function value(row: Row, path: string): unknown {
    const parts = path.trim().split(/(->>|->)/)
    let v: unknown = row[parts[0]] ?? null
    for (let i = 1; i < parts.length; i += 2) {
      v = v !== null && typeof v === "object" ? (v as Row)[parts[i + 1]] ?? null : null
      if (parts[i] === "->>" && v !== null) v = json(v)
    }
    return v
  }
  const project = (row: Row, columns: string): Row => columns.trim() === "*" ? { ...row } : Object.fromEntries(columns.split(",").map((c) => {
    const [, alias, path] = c.trim().match(/^(?:(\w+):)?(\w+(?:->>?\w+)*)$/) ?? fault(`select ${c.trim()}`)
    return [alias ?? path, value(row, path)]
  }))
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(json) : String(v).replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")))
  const like = (pattern: string, flags = "") => new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, "[^]*")}$`, flags)
  // Like SQL, a null never satisfies a comparison, negated or not.
  const compare = (a: unknown, b: unknown) => (typeof a === "number" ? a - Number(b) : json(a) < json(b) ? -1 : json(a) > json(b) ? 1 : 0)
  function test(op: string, a: unknown, b: unknown): boolean | null {
    if (op === "is") return b === null || b === "null" ? a === null : fault(`is ${json(b)}`)
    if (a === null) return null
    switch (op) {
      case "eq": return json(a) === json(b)
      case "neq": return json(a) !== json(b)
      case "in": return list(b).includes(json(a))
      case "gt": return compare(a, b) > 0
      case "gte": return compare(a, b) >= 0
      case "lt": return compare(a, b) < 0
      case "lte": return compare(a, b) <= 0
      case "like": return like(String(b)).test(json(a))
      case "ilike": return like(String(b), "i").test(json(a))
      default: return fault(`filter ${op}`)
    }
  }

  function from(table: string) {
    if (!(table in tables)) fault(`table ${table}`)
    const filters: ((r: Row) => boolean | null)[] = []
    const orders: { column: string; up: boolean }[] = []
    let columns = "*", first = 0, last = Infinity, one: "single" | "maybe" | null = null, count = false, head = false
    const add = (column: string, op: string, b: unknown, not = false) => {
      if (!tables[table].some((r) => column.split("->")[0] in r) && tables[table].length) fault(`filter on ${table}.${column}`)
      filters.push((r) => { const t = test(op, value(r, column), b); return t === null ? null : t !== not })
      return q
    }
    const q: Record<string, unknown> = {
      select: (c = "*", o: { count?: string; head?: boolean } = {}) => { columns = c; count = Boolean(o.count); head = Boolean(o.head); return q },
      not: (c: string, op: string, b: unknown) => add(c, op, b, true),
      or: (text: string) => {
        const parts = text.split(",").map((p) => p.match(/^([\w>-]+)\.(not\.)?(is|eq|ilike)\."?([^()"]+)"?$/) ?? fault(`or(${text})`))
        filters.push((r) => parts.some(([, c, not, op, b]) => { const t = test(op, value(r, c), b); return t !== null && t !== Boolean(not) }))
        return q
      },
      order: (column: string, o: { ascending?: boolean } = {}) => { orders.push({ column, up: o.ascending !== false }); return q },
      limit: (n: number) => { last = Math.min(last, first + n - 1); return q },
      range: (a: number, b: number) => { first = a; last = b; return q },
      single: () => { one = "single"; return q },
      maybeSingle: () => { one = "maybe"; return q },
      abortSignal: () => q,
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(() => {
        if (table === failing) return { data: null, count: null, error: { message: "stand-in outage", code: "GATE" } }
        const rows = tables[table].filter((r) => filters.every((f) => f(r) === true))
        rows.sort((a, b) => {
          for (const { column, up } of orders) {
            const x = value(a, column), y = value(b, column)
            const c = x === null || y === null ? Number(x === null) - Number(y === null) : compare(x, y)
            if (c) return up ? c : -c
          }
          return 0
        })
        // The API returns at most 1,000 rows a request.
        const page = rows.slice(first, Math.min(last + 1, first + 1000)).map((r) => project(r, columns))
        const error = one && (page.length > 1 || (one === "single" && !page.length)) ? { message: "not one row", code: "PGRST116" } : null
        return { data: error || head ? null : one ? page[0] ?? null : page, count: count ? rows.length : null, error }
      }).then(ok, no),
    }
    for (const op of ["eq", "neq", "in", "gt", "gte", "lt", "lte", "like", "ilike", "is"]) q[op] = (c: string, b: unknown) => add(c, op, b)
    return new Proxy(q, { get: (t, k) => (k in t || typeof k === "symbol" ? t[k as string] : fault(`${table}.${k}()`)) })
  }

  const client = new Proxy({ from, rpc: async () => ({ data: null, error: { message: "stand-in outage", code: "GATE" } }) } as Record<string, unknown>, {
    get: (t, k) => (k in t || typeof k === "symbol" || k === "then" ? t[k as string] : fault(`client.${String(k)}`)),
  })
  return { client: client as unknown as SupabaseClient, faults }
}
