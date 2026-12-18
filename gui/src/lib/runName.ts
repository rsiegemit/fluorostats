// What a run and its data are called, and when things happened, in one style everywhere:
// a run is named by its dataset ("Dextran study — Bright regions"), dates read
// "19 Nov 2026", and anything in the last week reads "today 00:14", "yesterday 22:58"
// or "Mon 14:02". ISO dates belong in file names only.

import type { Job } from "@/api/types";
import { ANALYSES, isAnalysisId } from "./analyses";
import { basename, isFiniteNumber, upperFirst, MISSING } from "./format";
import { fmtClock, fmtDate, fmtWeekday, sameDay } from "./dates";

const capital = upperFirst;

/** The analysis as a run's name says it, in the catalog's case: the registry's noun ("Bright regions", "Live/Dead viability"), else its title ("3D network and coverage"). */
export const analysisGist = (kind: string, title: string) => (isAnalysisId(kind) ? ANALYSES[kind].noun : undefined) ?? capital(title);

/** An analysis run (of stacks), not a table or stack command: one of the registry's. */
export const isAnalysisKind = (kind: string) => isAnalysisId(kind);

/** `s` matched literally in a regular expression. */
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What may be a date at the end of a folder name: day, month and year ("19.11.2026", "11-19-2026", "19.11.26"), or the year first ("2026-11-19", "20261119"). */
const TRAILING_DATE = /[\s_-]+(?:(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})|(\d{4})-?(\d{2})-?(\d{2}))$/;

const isYear = (y: number) => y >= 1900 && y <= 2099;
const isDayMonth = (d: number, m: number) => d >= 1 && d <= 31 && m >= 1 && m <= 12;

/** Whether the match is a calendar date: a plausible year, a month and a day (either order for day-first, as in US dates);
    a two-digit year only with two-digit day and month ("19.11.26"), so "1-2-10" or "3.5.24" stay part of the name. */
function isDate(m: RegExpExecArray): boolean {
  const [, a, b, y, iy, im, id] = m;
  if (iy) return isYear(Number(iy)) && isDayMonth(Number(id), Number(im));
  const twoDigitYear = y!.length === 2;
  if (twoDigitYear && (a!.length !== 2 || b!.length !== 2)) return false;
  if (!twoDigitYear && !isYear(Number(y))) return false;
  return isDayMonth(Number(a), Number(b)) || isDayMonth(Number(b), Number(a));
}

/** A folder's name without a trailing date ("Dextran study 19.11.2026" → "Dextran study"); numbers that are no date stay ("Doses 0.1.10"). */
export function datasetName(folder: string): string {
  const name = basename(folder);
  const date = TRAILING_DATE.exec(name);
  const stripped = date && isDate(date) ? name.slice(0, date.index) : name;
  return stripped || name;
}

/** A new run's default name: its dataset and analysis, "Dextran study — Bright regions". */
export function defaultRunTitle(kind: string, title: string, folder: string | null): string {
  const gist = analysisGist(kind, title);
  return folder ? `${datasetName(folder)} — ${gist}` : gist;
}

/** `title`, or its first free "<title> 2", "<title> 3", … when a run in `taken` already has it, so two runs never share a name. */
export function uniqueTitle(title: string, taken: readonly string[]): string {
  const used = new Set(taken);
  let n = 2;
  let out = title;
  while (used.has(out)) out = `${title} ${n++}`;
  return out;
}

/** `title`, told apart from a run in `taken` of that name by what this run is (`traits`: "4 h as control", "1 left out"):
    "Gel series — dye penetration, 4 h as control, 1 left out"; numbered ("… 2") only when that is taken too. */
export function distinctTitle(title: string, taken: readonly string[], traits: readonly string[]): string {
  if (!taken.includes(title) || !traits.length) return uniqueTitle(title, taken);
  return uniqueTitle(`${title}, ${traits.join(", ")}`, taken);
}

/** The default name runs had before 2026-12-09: "<analysis title>, 2026-12-08". */
const LEGACY = /^(.*), \d{4}-\d{2}-\d{2}$/;

/** A run's name: its label, or (for a run named by the old default) its dataset and analysis. */
export function runTitle(job: Pick<Job, "kind" | "label" | "source" | "parent">, kindTitle: string): string {
  const legacy = LEGACY.exec(job.label)?.[1] === kindTitle;
  // a run named only by its analysis ("3D network and coverage 2", a folder's default): named by its dataset as well
  const bare = new RegExp(`^(?:${escaped(kindTitle)}|${escaped(analysisGist(job.kind, kindTitle))})( \\d+)?$`).exec(job.label);
  if (bare && job.source && isAnalysisKind(job.kind)) return `${defaultRunTitle(job.kind, kindTitle, job.source)}${bare[1] ?? ""}`;
  if (job.label && job.label !== job.kind && !legacy) return job.label;
  return job.source && isAnalysisKind(job.kind) ? defaultRunTitle(job.kind, kindTitle, job.source) : kindTitle;
}

/** A side run's name and detail: "Plan sample size" and "Structures per mm³, Gel A 0.5% against Gel A 1%". */
export function sideRunParts(label: string, kindTitle: string): { title: string; detail: string } {
  const at = label.indexOf(": ");
  return at > 0 ? { title: label.slice(0, at), detail: label.slice(at + 2) } : { title: label || kindTitle, detail: "" };
}

/** The analysis to name beside a run's title, unless the title already says it: "Bright regions". */
export function runGist(title: string, kind: string, kindTitle: string): string | null {
  const gist = analysisGist(kind, kindTitle);
  return title.toLowerCase().includes(gist.toLowerCase()) ? null : gist;
}

export { fmtDate };

const DAY = 86_400_000;

/** A timestamp (seconds) as its date and time, "19 Nov 2026, 14:02": how two runs of one name are told apart. */
export function fmtDateTime(seconds: number | null | undefined): string {
  if (!isFiniteNumber(seconds)) return MISSING;
  const d = new Date(seconds * 1000);
  return `${fmtDate(d)}, ${fmtClock(d)}`;
}

/** A timestamp (seconds) as "today 00:14", "yesterday 22:58", "Mon 14:02" within a week, else "19 Nov 2026". */
export function fmtWhen(seconds: number | null | undefined, now: Date = new Date()): string {
  if (!isFiniteNumber(seconds)) return MISSING;
  const d = new Date(seconds * 1000);
  const time = fmtClock(d);
  if (sameDay(d, now)) return `today ${time}`;
  if (sameDay(d, new Date(now.getTime() - DAY))) return `yesterday ${time}`;
  const age = now.getTime() - d.getTime();
  if (age > 0 && age < 7 * DAY) return `${fmtWeekday(d)} ${time}`;
  return fmtDate(d);
}

/** The most characters of a run's name a home-screen row keeps before what sets it apart (a sweep's value): about what the
    narrowest card (`--card-w`) holds beside the longest value. */
export const RUN_HEAD_CHARS = 24;

/** `text` within `max` characters, cut after its last whole word with an ellipsis, so every row of one sweep is cut at the
    same word ("Hydrogel permability…"), never at a width that differs by a value's digits ("— Dy…", "— Dye…": design r4 R4-10). */
export function wordCut(text: string, max = RUN_HEAD_CHARS): string {
  if (text.length <= max) return text;
  const room = text.slice(0, max + 1);
  const at = room.search(/\s\S*$/);
  return `${(at > 0 ? room.slice(0, at) : text.slice(0, max)).replace(/[\s—–·,:;-]+$/u, "")}…`;
}

