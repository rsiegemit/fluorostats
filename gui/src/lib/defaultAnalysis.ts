// Which analysis Explore and Experiment open on before one is chosen, by one rule: the one the user chose
// last (on this computer), else the one the data at hand suits (Live/Dead when the stack's channels name a
// live and a dead dye; Dye penetration with depth for a one-channel z-stack with no-dye stacks beside it),
// else the general analysis for its planes. The rule is applied once, when what it needs has been read:
// data that arrives later, and other stacks opened later, never switch what the user already sees.

import type { Analysis, AnalysisId, Entry } from "@/api/types";
import { looksLikeBlank } from "@/features/library/libraryModel";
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

/** Whether a folder listing holds a z-stack the Explore rail lists under Blanks (`looksLikeBlank`, the one rule for
    both): named as having no dye ("no fluo 2", "blank", "unstained"), or named just "control" beside the samples. */
export const holdsBlanks = (entries: readonly Pick<Entry, "kind" | "path">[]) => entries.some((e) => e.kind === "volume" && looksLikeBlank(e.path));

/**
 * The channels a dataset's stacks most often carry (`others`, each stack's channel names as its header gives them;
 * a stack whose header names none counts for nothing), so the default follows the dataset, not whichever stack opened
 * first; `open` (the open stack's) on a tie or with nothing read beside it.
 */
export function datasetChannels(open: readonly string[], others: readonly (readonly string[])[]): readonly string[] {
  const counts = new Map<string, { channels: readonly string[]; n: number }>();
  for (const channels of others.filter((c) => c.some(Boolean))) {
    const key = channels.join("\n");
    counts.set(key, { channels, n: (counts.get(key)?.n ?? 0) + 1 });
  }
  const ranked = [...counts.values()].sort((a, b) => b.n - a.n);
  const [top, next] = ranked;
  return top && (!next || top.n > next.n) ? top.channels : open;
}

/** Whether the data looks like a dye's penetration: one channel, several planes, and no-dye stacks beside it. */
const looksLikePenetration = (planes: number | null, channels: readonly string[], blanksBeside: boolean) => blanksBeside && channels.length === 1 && planes !== null && planes > 1;

/**
 * The analysis to open on: the one last chosen when the catalog still has it; else Live/Dead for a stack whose
 * `channels` name a live and a dead dye (Alexa Fluor 488 and PI); else Dye penetration with depth for a one-channel
 * z-stack with no-dye stacks beside it (`blanksBeside`, `holdsBlanks` of its folder); else, for a stack of one plane
 * (`planes` 1), 2D coverage; else 3D network and coverage; else the catalog's first.
 */
export function defaultAnalysis(analyses: readonly Analysis[], planes: number | null = null, channels: readonly string[] = [], blanksBeside = false): Analysis | undefined {
  const byId = (id: string | null) => (id ? analyses.find((a) => a.id === id) : undefined);
  // by what the catalog says each does, not by its id: one that counts live and dead apart; one that fits windows over depth
  const countsLiveDead = analyses.find((a) => a.found_classes?.includes("live") && a.found_classes.includes("dead"));
  const fitsDepth = analyses.find((a) => a.fits_windows);
  const suited = namesLiveDead(channels) ? countsLiveDead : looksLikePenetration(planes, channels, blanksBeside) ? fitsDepth : undefined;
  return byId(lastAnalysis()) ?? suited ?? byId(planes === 1 ? GENERAL_2D : GENERAL_3D) ?? byId(GENERAL_3D) ?? analyses[0];
}
