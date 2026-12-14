// A run as every list shows it: its name, one detail line, and which runs are side
// runs (a table or stack command, e.g. a sample-size plan) of which run.

import { useCallback } from "react";
import type { Job } from "@/api/types";
import { useAnalyses } from "@/api/hooks";
import { useKindLabel } from "@/lib/kindLabel";
import { sampleNoun } from "@/lib/sampleNoun";
import { isAnalysisKind, runGist, runTitle, sideRunParts } from "@/lib/runName";
import { runStart, runsToday, stacksText } from "./jobModel";

export interface RunLabel {
  title: string;
  /** "Bright regions · 15 stacks" for a run, what was planned for a side run; may be "". */
  detail: string;
}

/** A side run: a command run on another run's tables or stacks. */
export const isSideRun = (job: Pick<Job, "kind">) => !isAnalysisKind(job.kind);

/** `job`'s name and detail, given its kind's title and what one of its samples is called (`sampleNoun`). */
export function runLabel(job: Job, kindTitle: string, noun = "stack"): RunLabel {
  if (isSideRun(job)) return sideRunParts(job.label, kindTitle);
  const title = runTitle(job, kindTitle);
  const stacks = stacksText(job, noun);
  return { title, detail: [runGist(title, job.kind, kindTitle), stacks].filter(Boolean).join(" · ") };
}

/** `job`'s one name as its header gives it: a side run's in full, with what it ran on ("Trend: 2 measures across
    A → C"), never its kind alone; a run's by its dataset (`runLabel`). */
export const runHeading = (job: Job, kindTitle: string): string => (isSideRun(job) ? job.label || kindTitle : runLabel(job, kindTitle).title);

/** `runLabel` bound to the catalogs' titles and each analysis's word for a sample. */
export function useRunLabel(): (job: Job) => RunLabel {
  const kindLabel = useKindLabel();
  const { data: analyses } = useAnalyses();
  return useCallback((job: Job) => runLabel(job, kindLabel(job.kind), sampleNoun(analyses?.find((a) => a.id === job.kind))), [kindLabel, analyses]);
}

/** What one sample of a job is called (`sampleNoun`), by its kind's catalog entry: for `progressText` and `stoppedSummary`. */
export function useJobNoun(): (job: Pick<Job, "kind">) => "image" | "stack" {
  const { data: analyses } = useAnalyses();
  return useCallback((job) => sampleNoun(analyses?.find((a) => a.id === job.kind)), [analyses]);
}

interface RunGroup {
  run: Job;
  /** Its side runs, newest first. */
  side: Job[];
}

/**
 * Runs newest first, each with its side runs under it; a side run whose run is gone stands alone, but a sample-size plan
 * (a board's Plan, drawn on its panel) without its run is no run of its own and is not listed.
 */
export function groupRuns(jobs: readonly Job[]): RunGroup[] {
  const ids = new Set(jobs.map((j) => j.id));
  const under = (j: Job) => isSideRun(j) && !!j.parent && ids.has(j.parent);
  const loosePlan = (j: Job) => j.kind === "power" && !under(j);
  return jobs.filter((j) => !under(j) && !loosePlan(j)).map((run) => ({ run, side: jobs.filter((j) => under(j) && j.parent === run.id) }));
}

/** The runs, newest first, without the side runs listed under them (`groupRuns`). */
export const topRuns = (jobs: readonly Job[]): Job[] => groupRuns(jobs).map((g) => g.run);

export { runStart };

/** The day's count as the jobs list shows it: the runs it lists, never the side analyses it does not ("" when none started today). */
export function todayText(jobs: readonly Job[], now: Date = new Date()): string {
  const runs = runsToday(topRuns(jobs), now);
  return runs ? `${runs} run${runs === 1 ? "" : "s"} today` : "";
}

/** The run Results opens on when none is chosen: the newest analysis run, never a side run. */
export const defaultRun = (jobs: readonly Job[], kinds?: readonly string[]): Job | undefined => jobs.find((j) => !isSideRun(j) && (!kinds || kinds.includes(j.kind)));
