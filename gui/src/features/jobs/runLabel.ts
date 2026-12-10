// A run as every list shows it: its name, one detail line, and which runs are side
// runs (a table or stack command, e.g. a sample-size plan) of which run.

import { useCallback } from "react";
import type { Job } from "@/api/types";
import { useKindLabel } from "@/lib/kindLabel";
import { isAnalysisKind, runGist, runTitle, sideRunParts } from "@/lib/runName";
import { runStart, runsToday } from "./jobModel";

export interface RunLabel {
  title: string;
  /** "Rounded structures · 15 stacks" for a run, what was planned for a side run; may be "". */
  detail: string;
}

/** A side run: a command run on another run's tables or stacks. */
export const isSideRun = (job: Pick<Job, "kind">) => !isAnalysisKind(job.kind);

/** `job`'s name and detail, given its kind's title. */
export function runLabel(job: Job, kindTitle: string): RunLabel {
  if (isSideRun(job)) return sideRunParts(job.label, kindTitle);
  const title = runTitle(job, kindTitle);
  const stacks = job.total ? `${job.total} ${job.total === 1 ? "stack" : "stacks"}` : null;
  return { title, detail: [runGist(title, job.kind, kindTitle), stacks].filter(Boolean).join(" · ") };
}

/** `runLabel` bound to the catalogs' titles. */
export function useRunLabel(): (job: Job) => RunLabel {
  const kindLabel = useKindLabel();
  return useCallback((job: Job) => runLabel(job, kindLabel(job.kind)), [kindLabel]);
}

export interface RunGroup {
  run: Job;
  /** Its side runs, newest first. */
  side: Job[];
}

/** Runs newest first, each with its side runs under it; a side run whose run is gone stands alone. */
export function groupRuns(jobs: readonly Job[]): RunGroup[] {
  const ids = new Set(jobs.map((j) => j.id));
  const under = (j: Job) => isSideRun(j) && !!j.parent && ids.has(j.parent);
  return jobs.filter((j) => !under(j)).map((run) => ({ run, side: jobs.filter((j) => under(j) && j.parent === run.id) }));
}

/** The runs, newest first, without the side runs listed under them (`groupRuns`). */
export const topRuns = (jobs: readonly Job[]): Job[] => groupRuns(jobs).map((g) => g.run);

export { runStart };

/** The day's count as the jobs list shows it: its runs, and the side analyses under them apart ("" when none started today). */
export function todayText(jobs: readonly Job[], now: Date = new Date()): string {
  const runs = runsToday(topRuns(jobs), now);
  const side = runsToday(jobs, now) - runs;
  if (runs + side === 0) return "";
  const head = `${runs} run${runs === 1 ? "" : "s"}`;
  return side ? `${head} and ${side} side ${side === 1 ? "analysis" : "analyses"} today` : `${head} today`;
}

/** The run Results opens on when none is chosen: the newest analysis run, never a side run. */
export const defaultRun = (jobs: readonly Job[], kinds?: readonly string[]): Job | undefined => jobs.find((j) => !isSideRun(j) && (!kinds || kinds.includes(j.kind)));
