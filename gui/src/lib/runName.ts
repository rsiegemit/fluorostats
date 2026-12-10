// What a run and its data are called, and when things happened, in one style everywhere:
// a run is named by its dataset ("Dextran study — rounded structures"), dates read
// "19 Nov 2026", and anything in the last week reads "today 00:14", "yesterday 22:58"
// or "Mon 14:02". ISO dates belong in file names only.

import type { Job } from "@/api/types";
import { ANALYSES, isAnalysisId } from "./analyses";
import { basename, isFiniteNumber } from "./format";

/** The analysis as a lower-case noun ("rounded structures", the registry's), else its title lower-cased ("3D network and coverage"). */
export const analysisGist = (kind: string, title: string) => (isAnalysisId(kind) ? ANALYSES[kind].noun : undefined) ?? title.charAt(0).toLowerCase() + title.slice(1);

/** An analysis run (of stacks), not a table or stack command: one of the registry's. */
export const isAnalysisKind = (kind: string) => isAnalysisId(kind);

const capital =(s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A date at the end of a folder name: "19.11.2026", "2026-11-19", "20261119". */
const TRAILING_DATE = /[\s_-]+(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-?\d{2}-?\d{2})$/;

/** A folder's name without a trailing date ("Dextran study 19.11.2026" → "Dextran study"). */
export function datasetName(folder: string): string {
  const name = basename(folder);
  const stripped = name.replace(TRAILING_DATE, "");
  return stripped || name;
}

/** A new run's default name: its dataset and analysis, "Dextran study — rounded structures". */
export function defaultRunTitle(kind: string, title: string, folder: string | null): string {
  const gist = analysisGist(kind, title);
  return folder ? `${datasetName(folder)} — ${gist}` : capital(gist);
}

/** `title`, or its first free "<title> 2", "<title> 3", … when a run in `taken` already has it, so two runs never share a name. */
export function uniqueTitle(title: string, taken: readonly string[]): string {
  const used = new Set(taken);
  let n = 2;
  let out = title;
  while (used.has(out)) out = `${title} ${n++}`;
  return out;
}

/** The default name runs had before 2026-12-09: "<analysis title>, 2026-12-08". */
const LEGACY = /^(.*), \d{4}-\d{2}-\d{2}$/;

/** A run's name: its label, or (for a run named by the old default) its dataset and analysis. */
export function runTitle(job: Pick<Job, "kind" | "label" | "source" | "parent">, kindTitle: string): string {
  const legacy = LEGACY.exec(job.label)?.[1] === kindTitle;
  if (job.label && job.label !== job.kind && !legacy) return job.label;
  return job.source && isAnalysisKind(job.kind) ? defaultRunTitle(job.kind, kindTitle, job.source) : kindTitle;
}

/** A side run's name and detail: "Plan sample size" and "Structures per mm³, Gel A 0.5% against Gel A 1%". */
export function sideRunParts(label: string, kindTitle: string): { title: string; detail: string } {
  const at = label.indexOf(": ");
  return at > 0 ? { title: label.slice(0, at), detail: label.slice(at + 2) } : { title: label || kindTitle, detail: "" };
}

/** The analysis to name beside a run's title, unless the title already says it: "Rounded structures". */
export function runGist(title: string, kind: string, kindTitle: string): string | null {
  const gist = analysisGist(kind, kindTitle);
  return title.toLowerCase().includes(gist.toLowerCase()) ? null : capital(gist);
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "19 Nov 2026". */
export const fmtDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const DAY = 86_400_000;

/** A timestamp (seconds) as "today 00:14", "yesterday 22:58", "Mon 14:02" within a week, else "19 Nov 2026". */
export function fmtWhen(seconds: number | null | undefined, now: Date = new Date()): string {
  if (!isFiniteNumber(seconds)) return "—";
  const d = new Date(seconds * 1000);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (sameDay(d, now)) return `today ${time}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, yesterday)) return `yesterday ${time}`;
  const age = now.getTime() - d.getTime();
  if (age > 0 && age < 7 * DAY) return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${time}`;
  return fmtDate(d);
}
