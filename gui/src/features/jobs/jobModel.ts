// Pure job logic shared by the jobs indicator, the notifications and Results:
// status vocabulary, progress text, durations, and the reduction of the server's
// event stream into job state.

import type { Job, JobStatus } from "@/api/types";
import { countdown, fmtRemaining, leftAt, recall, type EtaAnchor } from "@/lib/eta";
import type { Tone } from "@/components";
import { fmtDuration } from "@/lib/format";
import { fmtWhen, isAnalysisKind } from "@/lib/runName";
import { sameDay } from "@/lib/dates";
import { APP_NAME } from "@/lib/appName";
import { DATASET_LAYOUT } from "@/lib/copy";

const FINAL_STATUSES: readonly JobStatus[] = ["succeeded", "failed", "cancelled", "interrupted"];

export const isFinal = (status: JobStatus) => FINAL_STATUSES.includes(status);
export const isActive = (status: JobStatus) => status === "running" || status === "queued";

const STATUS: Record<JobStatus, { label: string; tone: Tone }> = {
  queued: { label: "Queued", tone: "neutral" },
  running: { label: "Running", tone: "accent" },
  succeeded: { label: "Finished", tone: "ok" },
  failed: { label: "Failed", tone: "error" },
  cancelled: { label: "Stopped", tone: "neutral" },
  interrupted: { label: "Interrupted", tone: "warn" },
};

export const statusLabel = (status: JobStatus) => STATUS[status].label;
export const statusTone = (status: JobStatus): Tone => STATUS[status].tone;

/** The error of a folder run that could not measure some files but wrote its tables for the rest (cli.py). */
export const PARTIAL_ERROR = /^(\d+) of (\d+) file\(s\) could not be measured/;

/** Whether a failed run still recorded results for the files it measured: incomplete, not failed. */
export const isIncomplete = (job: Pick<Job, "status"> & Partial<Pick<Job, "error" | "record">>) =>
  job.status === "failed" && !!job.record && !!job.error && PARTIAL_ERROR.test(job.error);

/** A job's status in a word, the same on every screen: "Incomplete" for a run with results for only some files. */
export const jobStatusLabel = (job: Pick<Job, "status"> & Partial<Pick<Job, "error" | "record">>) => (isIncomplete(job) ? "Incomplete" : statusLabel(job.status));
export const jobStatusTone = (job: Pick<Job, "status"> & Partial<Pick<Job, "error" | "record">>): Tone => (isIncomplete(job) ? "warn" : statusTone(job.status));

/** An incomplete run's stacks measured, of those it found (from its error); null for any other run. */
function measuredOf(job: Pick<Job, "status"> & Partial<Pick<Job, "error" | "record">>): { measured: number; found: number } | null {
  const m = isIncomplete(job) ? PARTIAL_ERROR.exec(job.error!) : null;
  return m ? { measured: Number(m[2]) - Number(m[1]), found: Number(m[2]) } : null;
}

/** A run's samples as every list says them, in its word for one (`sampleNoun`): "13 stacks", "6 images", or "12 of 13
    stacks measured" for an incomplete run; null when unknown. */
export function stacksText(job: Pick<Job, "status" | "total"> & Partial<Pick<Job, "error" | "record" | "measured">>, noun = "stack"): string | null {
  const part = measuredOf(job);
  if (part) return `${part.measured} of ${part.found} ${noun}${part.found === 1 ? "" : "s"} measured`;
  // a finished folder run counts the images its record lists (a container once per image), not the files it read (`total`)
  const n = job.measured || job.total;
  return n ? `${n} ${noun}${n === 1 ? "" : "s"}` : null;
}

/** Done stacks clamped to the total (the server's count may overshoot). */
export function progress(job: Pick<Job, "done" | "total">): { done: number; total: number | null; fraction: number | null } {
  const total = job.total && job.total > 0 ? job.total : null;
  const done = total === null ? Math.max(0, job.done) : Math.min(Math.max(0, job.done), total);
  return { done, total, fraction: total === null ? null : done / total };
}

/** "1 stack", "12 images". */
const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** "2 of 12 stacks", "1 stack analysed", "Waiting to start" (`noun`: what one sample is called, `sampleNoun`); a table or stack command
    (`kind` not an analysis) counts no stacks: "Simulating" for a plan, else "Working"; scoring a folder of
    segmentations counts its images: "3 of 8 images scored" (r14 walk-4). */
export function progressText(job: Pick<Job, "done" | "total" | "status"> & { kind?: string }, noun = "stack"): string {
  if (job.status === "queued") return "Waiting to start";
  const scored = progress(job);
  if (job.kind === "validate" && scored.total !== null) return `${scored.done} of ${scored.total} ${scored.total === 1 ? "image" : "images"} scored`;
  if (job.kind && !isAnalysisKind(job.kind)) return job.status !== "running" ? "" : job.kind === "power" ? "Simulating" : "Working";
  const { done, total } = progress(job);
  if (total !== null) {
    if (job.status === "running" && done >= total) return "Writing tables and figures";
    return `${done} of ${counted(total, noun)}`;
  }
  if (job.status === "running") return done > 0 ? `${counted(done, noun)} analysed` : "Analysing";
  return done > 0 ? `${counted(done, noun)} analysed` : "";
}

/** Seconds the job has run (to now while it runs); null before it starts. */
export function durationSeconds(job: Pick<Job, "started" | "finished">, nowSeconds: number): number | null {
  if (job.started === null) return null;
  return Math.max(0, (job.finished ?? nowSeconds) - job.started);
}

/** Each running job's last projection, so every screen counts down the same estimate. */
const anchors = new Map<string, EtaAnchor>();
/** Each running job's stacks done when last seen, and when (s into the run) its first was seen finish. */
const watched = new Map<string, { done: number; firstAt: number | null }>();

/** The key the seconds per stack of a finished run are remembered under (runEstimate). */
export const runPaceKey = (kind: string) => `run-stack:${kind}`;

/** When the job's first stack was seen finish, known only when it was watched going from none to one. */
function firstSeen(id: string, done: number, elapsed: number): number | null {
  const was = watched.get(id);
  const firstAt = was?.firstAt ?? (was && was.done === 0 && done >= 1 ? elapsed : null);
  watched.set(id, { done, firstAt });
  return firstAt;
}

/** Seconds left for a running job: projected from its pace (or this computer's earlier runs of the same
    analysis) when a stack finishes, then counted down (never up) until the next; null with no basis. */
export function remainingSeconds(job: Pick<Job, "id" | "status" | "started" | "done" | "total"> & { kind?: string; workers?: number | null }, nowSeconds: number): number | null {
  const { done, total } = progress(job);
  const running = job.status === "running" && job.started !== null;
  const elapsed = running ? nowSeconds - job.started! : 0;
  const pace = {
    firstAt: running ? firstSeen(job.id, done, elapsed) : null,
    remembered: job.kind ? recall(runPaceKey(job.kind)) : null,
    workers: job.workers ?? null,
  };
  const anchor = running ? countdown(anchors.get(job.id) ?? null, done, total, elapsed, nowSeconds, pace) : null;
  if (anchor) anchors.set(job.id, anchor);
  else anchors.delete(job.id);
  return leftAt(anchor, nowSeconds);
}

/** "about 4 min left" for a running job (see remainingSeconds); "" while there is no basis for a number. */
export function remainingText(job: Pick<Job, "id" | "status" | "started" | "done" | "total"> & { kind?: string; workers?: number | null }, nowSeconds: number): string {
  const left = remainingSeconds(job, nowSeconds);
  return left === null ? "" : fmtRemaining(left);
}

export const durationText = (job: Pick<Job, "started" | "finished">, nowSeconds: number) => {
  const d = durationSeconds(job, nowSeconds);
  return d === null ? "" : fmtDuration(d);
};


export { fmtWhen };

/** The run that ended most recently, or null when none has. */
export function lastEnded(jobs: readonly Job[]): Job | null {
  return jobs.reduce<Job | null>((best, j) => {
    if (!isFinal(j.status)) return best;
    const t = j.finished ?? j.created;
    return best === null || t > (best.finished ?? best.created) ? j : best;
  }, null);
}

/** When a run started (or was queued, before it starts): the one time every screen dates a run by. */
export const runStart = (job: Pick<Job, "started" | "created">): number => job.started ?? job.created;

/** Runs started on `now`'s calendar day. */
export const runsToday = (jobs: readonly Job[], now: Date = new Date()) =>
  jobs.filter((j) => sameDay(new Date(runStart(j) * 1000), now)).length;

const ENDED: Record<JobStatus, string> = {
  queued: "is waiting",
  running: "is running",
  succeeded: "finished",
  failed: "failed",
  cancelled: "was stopped",
  interrupted: "stopped part-way",
};

/** "Last run finished 11:49" (today), "… failed yesterday 14:02", "… finished 3 Dec 2026". */
export function lastRunText(job: Pick<Job, "status" | "finished" | "created">, now: Date = new Date()): string {
  const when = fmtWhen(job.finished ?? job.created, now).replace(/^today /, "");
  return `Last run ${ENDED[job.status]} ${when}`;
}

/** Newest first. */
export const sortJobs = (jobs: readonly Job[]) => [...jobs].sort((a, b) => b.created - a.created);

/** A job list with one job replaced (or added) by a newer state. */
export function upsertJob(jobs: readonly Job[] | undefined, job: Job): Job[] {
  const list = jobs ?? [];
  return list.some((j) => j.id === job.id) ? list.map((j) => (j.id === job.id ? job : j)) : sortJobs([job, ...list]);
}

// --- server-sent events --------------------------------------------------------

export type JobEvent = { type: "log"; text: string } | { type: "job"; job: Job } | { type: "invalid" };

/** One SSE message: `log` carries a JSON string, `job` the Job JSON. */
export function parseJobEvent(type: string, data: string): JobEvent {
  try {
    const value: unknown = JSON.parse(data);
    if (type === "log" && typeof value === "string") return { type: "log", text: value };
    if (type === "job" && value && typeof value === "object" && "id" in value && "status" in value) {
      return { type: "job", job: value as Job };
    }
  } catch {
    /* fall through */
  }
  return { type: "invalid" };
}

export interface StreamState {
  job: Job | null;
  log: string;
  /** True once the stream has delivered a final state (the log is then complete). */
  ended: boolean;
}

export const emptyStream: StreamState = { job: null, log: "", ended: false };

/** Most console text kept in memory for one job's live log. */
export const LOG_LIMIT = 400_000;

export function reduceStream(state: StreamState, event: JobEvent): StreamState {
  if (event.type === "log") {
    const log = state.log + event.text;
    return { ...state, log: log.length > LOG_LIMIT ? log.slice(log.length - LOG_LIMIT) : log };
  }
  if (event.type === "job") return { ...state, job: event.job, ended: isFinal(event.job.status) };
  return state;
}

/** Jobs that moved from active to final between two snapshots (finish notifications). */
export function newlyFinished(before: ReadonlyMap<string, JobStatus>, jobs: readonly Job[]): Job[] {
  return jobs.filter((j) => isFinal(j.status) && before.has(j.id) && isActive(before.get(j.id)!));
}

/** The Results route for a job. */
export const resultsHref = (jobId: string) => `/results?job=${encodeURIComponent(jobId)}`;

/** The job on screen at this route: its results, or its Running screen in Experiment (which
    opens the results itself when it finishes); null for none. */
export function viewedJob(pathname: string, search: string): string | null {
  if (!pathname.startsWith("/results") && !pathname.startsWith("/experiment")) return null;
  return new URLSearchParams(search).get("job");
}

/** The folder of the run the results route shows: the one named in `?path=` (a run opened from disk), else that of the job in `?job=`. */
function viewedFolder(pathname: string, search: string, jobs: readonly Pick<Job, "id" | "output_dir">[]): string | null {
  if (!pathname.startsWith("/results")) return null;
  const params = new URLSearchParams(search);
  const job = params.get("job");
  return params.get("path") ?? (job ? (jobs.find((j) => j.id === job)?.output_dir ?? null) : null);
}

/** Whether how a run ended is already on screen, so no notice offers to open it: its own results (or Running screen), or,
    for a repeat of the run on screen (a sweep names the folder of the run it repeats, `sweep.parent`), that run's Sweep tab,
    which reads the repeats back as they finish. The run on screen may itself be one of the repeats: the same sweep. */
export function endOnScreen(job: Pick<Job, "id" | "sweep">, pathname: string, search: string, jobs: readonly Pick<Job, "id" | "output_dir" | "sweep">[] = []): boolean {
  const viewed = viewedJob(pathname, search);
  if (viewed !== null && job.id === viewed) return true;
  const folder = viewedFolder(pathname, search, jobs);
  if (!job.sweep || folder === null || new URLSearchParams(search).get("tab") !== "sweep") return false;
  const sweepOf = jobs.find((j) => j.output_dir === folder && j.sweep)?.sweep?.parent ?? folder;
  return job.sweep.parent === sweepOf;
}

/** The kinds of side run set up in a dialog on a table or stack (not in Experiment). */
const SIDE_RUNS: readonly string[] = ["stats", "power", "figure", "project", "render", "agreement", "validate", "join"];

/** A stopped run in one sentence: how far an analysis got (its tables are written only at the end, so none were), or that a side run did not finish. */
export function stoppedSummary(job: Pick<Job, "status" | "done" | "total"> & { kind?: string }, noun = "stack"): string {
  if (job.kind && !isAnalysisKind(job.kind)) return "Stopped before it finished, so nothing was written.";
  const { done, total } = progress(job);
  const far = !done ? `before any ${noun} was measured` : total === null ? `after ${counted(done, noun)}` : `after ${done} of ${counted(total, noun)}`;
  return `Stopped ${far}; no tables were written.`;
}

/** What to try after a run stopped, in plain words: an analysis is set up again in Experiment, a side run where it was set up. */
export function failureAdvice(job: Pick<Job, "status" | "error"> & { kind?: string }): string {
  const side = SIDE_RUNS.includes(job.kind ?? "");
  const again = side ? "Run it again from where you set it up." : "Run it again from Experiment.";
  if (job.status === "cancelled") return `You stopped this run. ${again}`;
  if (job.status === "interrupted") return `${APP_NAME} closed while this run was going, so it stopped part-way: you did not stop it. ${again}`;
  const error = job.error ?? "";
  if (!side && /no (volume|image) files found/i.test(error)) {
    return `Choose a folder that holds ${DATASET_LAYOUT}, and check that the stacks' file type is supported.`;
  }
  if (/not found|no such file|does not exist/i.test(error)) {
    return `A file the run needs was moved, renamed or is on a drive that is not connected. ${side ? "Check the files where you set it up" : "Check the paths in Experiment"} and run again.`;
  }
  if (/memory/i.test(error)) return "The computer ran out of memory. Close other programs, or run fewer stacks at a time.";
  // an error inside the app (`gui.jobs.INTERNAL_ERROR`): never sent to fix the data or settings it just cleared (r14 corr L-e)
  if (/an error of its own/i.test(error)) return "Nothing in your data or settings needs changing: run it again, and if it stops on the same error, report it with the log below.";
  if (job.kind === "validate") {
    // `validate_batch`'s refusals when no image found its truth
    if (/no label image in .* (could be paired with|has) a ground truth/i.test(error)) {
      return "No saved label image matched a ground truth in the folder chosen. Score again and choose the folder that holds the true label images: the data folder the run read, or a folder beside it.";
    }
    return "The last lines of the log below usually name the image or folder at fault. Score again from the run and choose another ground-truth folder.";
  }
  return side
    ? "The last lines of the log below usually name the column or setting at fault. Change it where you set it up and run again."
    : "The last lines of the log below usually name the file or setting at fault. Fix it in Experiment and run again.";
}

/** A setting as a refusal can name it: its label, its option and its choices in words. */
type NamedSetting = { label: string; flag?: string | null; choice_labels?: Record<string, string> | null };

/**
 * A command's refusal with every command-line option it names given as the setting's label
 * (“--stratum COLUMN” → “Compare within each”; “--analysis stratified” → that choice's words),
 * without click's “Error: ”. Options no setting has stay as they are.
 */
export function errorInWords(error: string, params: readonly NamedSetting[]): string {
  let text = error.replace(/^Error:\s*/, "");
  for (const p of params) {
    if (!p.flag) continue;
    const flag = p.flag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`${flag}(?: ([a-z][\\w-]*)| [A-Z][A-Z_]*)?(?![\\w-])`, "g"), (_, choice: string | undefined) => {
      const words = choice ? p.choice_labels?.[choice] : undefined;
      return words ? `“${words}”` : choice ? `“${p.label}” ${choice}` : `“${p.label}”`;
    });
  }
  return text;
}
