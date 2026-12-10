// Which analysis Analyze and Experiment open on before one is chosen: the one the user chose
// last (on this computer), else the one the open stack suits, never a specialised analysis
// that only fits one kind of experiment.

import type { Analysis, AnalysisId } from "@/api/types";
import { safeLocalStorage } from "./storage";

const LAST_KEY = "fluorostats.lastAnalysis";

/** The most general analyses: for a z-stack, and for a single plane. */
const GENERAL_3D: AnalysisId = "quant3d";
const GENERAL_2D: AnalysisId = "quant2d";

/** Remember `id` as the analysis last chosen, for the next Analyze or Experiment that opens without one. */
export function rememberAnalysis(id: AnalysisId) {
  try {
    safeLocalStorage()?.setItem(LAST_KEY, id);
  } catch {
    /* blocked storage: the next one opens on the stack's default */
  }
}

function lastAnalysis(): string | null {
  try {
    return safeLocalStorage()?.getItem(LAST_KEY) ?? null;
  } catch {
    return null; // blocked storage
  }
}

/**
 * The analysis to open on: the one last chosen when the catalog still has it; else, for a stack of one
 * plane (`planes` 1), 2D coverage; else 3D network and coverage; else the catalog's first.
 */
export function defaultAnalysis(analyses: readonly Analysis[], planes: number | null = null): Analysis | undefined {
  const byId = (id: string | null) => (id ? analyses.find((a) => a.id === id) : undefined);
  return byId(lastAnalysis()) ?? byId(planes === 1 ? GENERAL_2D : GENERAL_3D) ?? byId(GENERAL_3D) ?? analyses[0];
}
