// Hard boundary: importing this from a client component is a build
// error, so the service-role client can never reach the browser.
import "server-only"

import { AsyncLocalStorage } from "node:async_hooks"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()

export const supabaseAdminConfigError =
  supabaseUrl && serviceRoleKey
    ? null
    : "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY."

const client = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  : null

const standIn = new AsyncLocalStorage<SupabaseClient>()

/** Only for the daily safety check (gate-check-server.ts): while `work` runs,
 *  and only inside it, supabaseAdmin is `db`. Other requests on the same
 *  server keep the real client. */
export const withStandInDatabase = <T>(db: SupabaseClient, work: () => Promise<T>): Promise<T> => standIn.run(db, work)

export const supabaseAdmin: SupabaseClient | null = client && new Proxy(client, {
  get(real, key) {
    const db = standIn.getStore() ?? real
    const value = Reflect.get(db, key, db)
    return typeof value === "function" ? value.bind(db) : value
  },
})
