// How long a run will take: the seconds per stack the last runs of the same
// analysis took on this computer (remembered by the Running screen), times the stacks.

import { recall, remember } from "@/lib/eta";
import { runPaceKey as key } from "@/features/jobs/jobModel";

/** Remember a finished run's seconds per stack, for the next estimate. */
export function rememberRun(kind: string, seconds: number, stacks: number): void {
  if (stacks > 0) remember(key(kind), seconds / stacks);
}

/** "about 3 minutes", "under a minute"; null before any run of `kind` finished here. */
export function estimateText(kind: string, stacks: number, storage?: Storage): string | null {
  const perStack = recall(key(kind), storage);
  if (perStack === null || stacks < 1) return null;
  const min = Math.round((perStack * stacks) / 60);
  if (min < 1) return "under a minute";
  if (min < 60) return `about ${min} ${min === 1 ? "minute" : "minutes"}`;
  const h = Math.round(min / 6) / 10;
  return `about ${h} hours`;
}

/** The footer's line under the conditions' own sentence: how long the run takes here, once known. */
export function runTime(kind: string | null, stacks: number, storage?: Storage): string {
  const time = kind ? estimateText(kind, stacks, storage) : null;
  return time ? `${time.charAt(0).toUpperCase()}${time.slice(1)} on this computer.` : "Ready to run.";
}

/** The footer's sentence: what will run and, once known, roughly how long it takes here. */
export function runEstimate(summary: string, kind: string | null, stacks: number, storage?: Storage): string {
  const time = kind ? estimateText(kind, stacks, storage) : null;
  const lead = summary.charAt(0).toUpperCase() + summary.slice(1);
  return time ? `${lead}, ${time} on this computer.` : `${lead}.`;
}
