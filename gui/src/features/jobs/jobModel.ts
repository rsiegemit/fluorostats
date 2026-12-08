// Pure job logic shared by the jobs indicator, the notifications and Results:
// status vocabulary, progress text, durations, and the reduction of the server's
// event stream into job state.

import type { Analysis, Job, JobKind, JobStatus } from "@/api/types";
import type { Tone } from "@/components";
import { fmtDuration } from "@/lib/format";

export const FINAL_STATUSES: readonly JobStatus[] = ["succeeded", "failed", "cancelled", "interrupted"];

export const isFinal = (status: JobStatus) => FINAL_STATUSES.includes(status);
export const isActive = (status: JobStatus) => status === "running" || status === "queued";

const STATUS: Record<JobStatus, { label: string; tone: Tone }> = {
  queued: { label: "Queued", tone: "neutral" },
  running: { label: "Running", tone: "accent" },
  succeeded: { label: "Finished", tone: "ok" },
  failed: { label: "Failed", tone: "error" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  interrupted: { label: "Interrupted", tone: "warn" },
};

export const statusLabel = (status: JobStatus) => STATUS[status].label;
export const statusTone = (status: JobStatus): Tone => STATUS[status].tone;

/** The catalog's titles (what the analysis picker shows), used until the catalog loads. */
const KIND: Record<JobKind, string> = {
  domains: "Find rounded structures",
  depth: "Dye penetration with depth",
  viability: "Live/Dead viability",
  quant3d: "3D network and coverage",
  quant2d: "2D coverage",
};

type Titles = readonly Pick<Analysis, "id" | "title">[];

/** The analysis's one name, as the picker shows it ("Find rounded structures"). */
export function kindLabel(kind: string | null | undefined, catalog?: Titles): string {
  if (!kind) return "Analysis";
  const title = catalog?.find((a) => a.id === kind)?.title;
  if (title) return title;
  return kind in KIND ? KIND[kind as JobKind] : kind;
}

/** The record's name: the title plus the command that ran ("Find rounded structures (fluorostats domains)"). */
export const kindRecordLabel = (kind: string | null | undefined, catalog?: Titles): string =>
  kind ? `${kindLabel(kind, catalog)} (fluorostats ${kind})` : kindLabel(kind, catalog);

/** Done stacks clamped to the total (the server's count may overshoot). */
export function progress(job: Pick<Job, "done" | "total">): { done: number; total: number | null; fraction: number | null } {
  const total = job.total && job.total > 0 ? job.total : null;
  const done = total === null ? Math.max(0, job.done) : Math.min(Math.max(0, job.done), total);
  return { done, total, fraction: total === null ? null : done / total };
}

/** "2 of 12 stacks", "1 stack analysed", "Waiting to start". */
export function progressText(job: Pick<Job, "done" | "total" | "status">): string {
  if (job.status === "queued") return "Waiting to start";
  const { done, total } = progress(job);
  if (total !== null) {
    if (job.status === "running" && done >= total) return "Writing tables and figures";
    return `${done} of ${total} ${total === 1 ? "stack" : "stacks"}`;
  }
  if (job.status === "running") return done > 0 ? `${done} ${done === 1 ? "stack" : "stacks"} analysed` : "Analysing";
  return done > 0 ? `${done} ${done === 1 ? "stack" : "stacks"} analysed` : "";
}

/** Seconds the job has run (to now while it runs); null before it starts. */
export function durationSeconds(job: Pick<Job, "started" | "finished">, nowSeconds: number): number | null {
  if (job.started === null) return null;
  return Math.max(0, (job.finished ?? nowSeconds) - job.started);
}

export const durationText = (job: Pick<Job, "started" | "finished">, nowSeconds: number) => {
  const d = durationSeconds(job, nowSeconds);
  return d === null ? "" : fmtDuration(d);
};

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** A timestamp (seconds) as "Today 11:29", "Yesterday 14:02" or "3 Dec 2026, 11:29". */
export function fmtWhen(seconds: number | null | undefined, now: Date = new Date()): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  const d = new Date(seconds * 1000);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (sameDay(d, now)) return `Today ${time}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return `Yesterday ${time}`;
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return `${date}, ${time}`;
}

/** The run that ended most recently, or null when none has. */
export function lastEnded(jobs: readonly Job[]): Job | null {
  return jobs.reduce<Job | null>((best, j) => {
    if (!isFinal(j.status)) return best;
    const t = j.finished ?? j.created;
    return best === null || t > (best.finished ?? best.created) ? j : best;
  }, null);
}

/** Runs started on `now`'s calendar day. */
export const runsToday = (jobs: readonly Job[], now: Date = new Date()) =>
  jobs.filter((j) => sameDay(new Date(j.created * 1000), now)).length;

const ENDED: Record<JobStatus, string> = {
  queued: "is waiting",
  running: "is running",
  succeeded: "finished",
  failed: "failed",
  cancelled: "was cancelled",
  interrupted: "stopped part-way",
};

/** "Last run finished 11:49" (today), "… failed yesterday 14:02", "… finished 3 Dec 2026, 11:29". */
export function lastRunText(job: Pick<Job, "status" | "finished" | "created">, now: Date = new Date()): string {
  const when = fmtWhen(job.finished ?? job.created, now);
  const time = when.startsWith("Today ") ? when.slice(6) : when.startsWith("Yesterday ") ? `yesterday ${when.slice(10)}` : when;
  return `Last run ${ENDED[job.status]} ${time}`;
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

/** What to try after a run stopped, in plain words. */
export function failureAdvice(job: Pick<Job, "status" | "error">): string {
  if (job.status === "cancelled") {
    return "You cancelled this run. Outputs it had written may be incomplete; run it again from Experiment to get the full results.";
  }
  if (job.status === "interrupted") return "FluoroStats was closed while this ran, so it stopped part-way. Run it again from Experiment.";
  const error = job.error ?? "";
  if (/no (volume|image) files found/i.test(error)) {
    return "Choose a folder that holds the stacks themselves (one subfolder per condition), and check that their file type is supported.";
  }
  if (/not found|no such file|does not exist/i.test(error)) {
    return "A file the run needs was moved, renamed or is on a drive that is not connected. Check the paths in Experiment and run again.";
  }
  if (/memory/i.test(error)) return "The computer ran out of memory. Close other programs, or run fewer stacks at a time.";
  return "The last lines of the log below usually name the file or setting at fault. Fix it in Experiment and run again.";
}
