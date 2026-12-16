import "server-only"

import { supabaseAdmin } from "@/lib/supabase-admin"
import { brainNotes, brainRanking, type BrainNote, type BrainRanking, type BrainRun } from "@/lib/crm-brain"

async function latest(kind: "ranking" | "research_notes"): Promise<BrainRun | null> {
  if (!supabaseAdmin) return null
  // A missing table (migration not applied yet) reads as no run.
  const { data, error } = await supabaseAdmin.from("crm_brain_runs").select("day,output").eq("kind", kind)
    .order("id", { ascending: false }).limit(1)
  if (error || !data?.length) return null
  return { day: String(data[0].day), output: data[0].output }
}

export async function getBrain(): Promise<{ ranking: BrainRanking | null; notes: BrainNote[]; notesDay: string | null }> {
  const [ranking, notes] = await Promise.all([latest("ranking"), latest("research_notes")])
  return { ranking: brainRanking(ranking), notes: brainNotes(notes), notesDay: notes?.day ?? null }
}
