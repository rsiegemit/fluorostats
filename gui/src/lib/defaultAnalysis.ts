// Which analysis Explore and Experiment open on before one is chosen, by one rule: the one the user chose
// last (on this computer), else the one the stack at hand suits (Live/Dead when its channels name a live
// and a dead dye), never a specialised analysis that only fits one kind of experiment. The rule is applied
// once, before an analysis is shown: data that arrives later never switches what the user already sees.

import type { Analysis, AnalysisId } from "@/api/types";
import { namesLiveDead } from "./liveDeadDyes";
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
 * The analysis to open on: the one last chosen when the catalog still has it; else Live/Dead for a stack whose
 * `channels` name a live and a dead dye (Alexa Fluor 488 and PI); else, for a stack of one plane (`planes` 1),
 * 2D coverage; else 3D network and coverage; else the catalog's first.
 */
export function defaultAnalysis(analyses: readonly Analysis[], planes: number | null = null, channels: readonly string[] = []): Analysis | undefined {
  const byId = (id: string | null) => (id ? analyses.find((a) => a.id === id) : undefined);
  const suited = namesLiveDead(channels) ? byId("viability") : undefined;
  return byId(lastAnalysis()) ?? suited ?? byId(planes === 1 ? GENERAL_2D : GENERAL_3D) ?? byId(GENERAL_3D) ?? analyses[0];
}
