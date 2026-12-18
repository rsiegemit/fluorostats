// Each stack's state in a running batch, from what the run says: its log names
// every stack as it is measured ("  [group/role] label", report.print_stack_line; the line comes when the
// stack is done, as the engine's pipe says it: `parallel.map_stacks`), and the job carries its status.
// Pure, so the Running screen only draws it.

import { type Job, ROLE } from "@/api/types";
import { isIncomplete, PARTIAL_ERROR, progress } from "@/features/jobs/jobModel";
import type { PlannedStack } from "./runPlan";
import { plainWarning } from "@/features/analyze/labels";
import { basename } from "@/lib/format";

export type StackState = "measured" | "measuring" | "waiting" | "failed" | "notMeasured";

/** A line naming a stack: two spaces, the [tag] (group, or group/role), then the label. */
const STACK_LINE = /^ {2}\[([^\]]+)\] (.+)$/;

/** The [tag] and label of every stack line in the log, in order. */
export function announced(log: string): { tag: string; label: string }[] {
  return log.split("\n").flatMap((line) => {
    const m = STACK_LINE.exec(line.replace(/\r$/, ""));
    return m ? [{ tag: m[1]!, label: m[2]!.trim() }] : [];
  });
}

/** A warning Python's multiprocessing writes as its worker processes are torn down (a stopped run's leaked semaphores, say). */
const TEARDOWN_WARNING = /[\\/]multiprocessing[\\/][\w.]+\.py:\d+: [A-Z]\w*: /;

/**
 * A Python warning as the interpreter prints it, of any category ("RuntimeWarning", the
 * library's "DataNote", another library's own) and from a path that may hold spaces:
 * "/…/cli_methods.py:211: DataNote: <message>".
 */
const PY_WARNING = /^.*?\.py:\d+: [A-Z]\w*: (.*)$/;
/** A note or warning as the run prints it now (`notes.plain`): "note: …" (about the data) or "warning: …". */
const PLAIN_WARNING = /^(note|warning): (.*)$/;

/** The reader's guess at an axis the file leaves unnamed (`io_canonical`), in words: the planes read as depth. */
const AXIS_GUESS = /^the file labels axes '(\w+)'; assuming the unlabelled axis of length (\d+) is z\. If it is not, save the file with all axes named\.?$/;

/** A warning's message in the app's words. */
const warningWords = (message: string) => {
  const axis = AXIS_GUESS.exec(message.trim());
  return axis ? `The file names only some of its axes, so its ${axis[2]} planes are read as depth (z). If they are not, save the file with every axis named.` : plainWarning(message);
};

/**
 * The lines written for people: a teardown warning dropped, every other Python warning as its
 * message alone in the app's words (`plainWarning`), without the code location and the source
 * line printed under it, and a message said once however often it repeats. The raw log keeps all.
 */
function forPeople(lines: readonly string[]): string[] {
  const out: string[] = [];
  const said = new Set<string>();
  let after = false;
  for (const line of lines) {
    const bare = line.replace(/\r$/, "");
    const warning = PY_WARNING.exec(bare);
    const plain = PLAIN_WARNING.exec(bare);
    const source = after && /^\s+\S/.test(line);
    after = !!warning;
    if (source || TEARDOWN_WARNING.test(line)) continue;
    if (!warning && !plain) {
      out.push(line);
      continue;
    }
    const text = plain ? `${plain[1] === "note" ? "Note" : "Warning"}: ${warningWords(plain[2]!)}` : `Warning: ${warningWords(warning![1]!)}`;
    if (!said.has(text)) out.push(text);
    said.add(text);
  }
  return out;
}

/**
 * The log for reading: each stack line ("  [Gel B/primary] Gel B d1") as "Measured Gel B d1
 * (Gel B)", an extra field said so; a Python warning as its message (`forPeople`); every other
 * line as written. The raw log is copied whole.
 */
export function readableLog(log: string): string {
  return forPeople(log.split("\n"))
    .map((line) => {
      const m = STACK_LINE.exec(line.replace(/\r$/, ""));
      const read = TABLE_LINE.exec(line.replace(/\r$/, ""));
      // a table command's count of what it read, in words: "13 samples in 2 conditions: Day 1, Day 5" (r15 Live/Dead Plan log)
      if (read) return `${read[1]} ${read[1] === "1" ? "sample" : "samples"} in ${read[2]} ${read[3] === "group" ? "conditions" : `groups of “${read[3]}”`}: ${read[4]}`;
      if (!m) return line;
      // an image scored against its truth (`cli_methods._score_folder`): which, in which condition (its tag; an older
      // log's tag is the image), never its raw scores, which its tables hold (r15 quant walk S11)
      const score = SCORE_LINE.exec(m[2]!.trim());
      if (score) return score[1] ? `${m[1]}: scored ${score[1]} against ${score[2]}` : `Scored ${m[1]} against ${score[2]}`;
      const [group, role] = m[1]!.split("/");
      return `Measured ${m[2]!.trim()} (${group}${role === ROLE.aux ? ", extra field" : ""})`;
    })
    .join("\n");
}

/** A table command's count of the rows it read (`cli_stats._load`): "13 rows in 2 groups of 'group': Day 1, Day 5". */
const TABLE_LINE = /^(\d+) rows in (\d+) groups of '(.+)': (.*)$/;

/** A scored image's line after its condition: "s1.tif vs truth.tif: dice=0.9, f1=…" (an older log: "vs truth.tif: …" after the image). */
const SCORE_LINE = /^(?:(.+?) )?vs (.+?): dice=/;

/** Whether the log has named this stack (its tag is its group, or "group/role"). */
const named = (lines: { tag: string; label: string }[], st: PlannedStack) =>
  lines.some((l) => l.label === st.label && (l.tag === st.group || l.tag.startsWith(`${st.group}/`)));

/** The files a run could not measure, from its error ("  Gelatin/a.oib: why"), as "condition/file" with why. */
export function failedReasons(error: string | null | undefined): ReadonlyMap<string, string> {
  if (!error || !(PARTIAL_ERROR.test(error) || refusal(error) !== null)) return new Map();
  return new Map(error.split("\n").slice(1).flatMap((line) => {
    const at = line.trim().indexOf(": ");
    return at > 0 ? [[line.trim().slice(0, at), line.trim().slice(at + 2)] as const] : [];
  }));
}

/** Why the file of `group` that goes by any of `names` (its file name, or its label: the name without its extension) could not be measured; undefined if it could. */
export function whyFailed(failed: ReadonlyMap<string, string>, group: string, names: readonly string[]): string | undefined {
  for (const [file, why] of failed) if (names.some((n) => [file, file.replace(/\.\w+$/, "")].includes(`${group}/${n}`))) return why;
  return undefined;
}

/** The refusal of a run in which no stack could be measured (`report.all_failed`): the first stack's own words, as the run
    says them before "No stack could be measured". Null for any other error. */
export const refusal = (error: string | null | undefined): string | null => /^(?:[^:\n]+\.\w+: )?(.+?)\. No stack could be measured:/s.exec(error ?? "")?.[1] ?? null;

/** Why each planned stack could not be measured, by its condition and its file name or label; undefined for one that could.
    In a run in which none could be, every stack, though the log named them all: each with its own cause where the error lists
    it per file (`report.all_failed` does when they differ), else with none (""), the run's one cause being said once above
    the table, never the first stack's on every row. */
export const stackFailures = (stacks: readonly PlannedStack[], error: string | null | undefined) => {
  const failed = failedReasons(error);
  const none = refusal(error) !== null;
  return stacks.map((st) => whyFailed(failed, st.group, [basename(st.path), st.label]) ?? (none ? "" : undefined));
};

/** Every planned stack's state: named in the log is measured, unless the run's error (`error`) lists
    it as a file it could not measure; while it runs, the first one not named yet is being measured;
    after a failure it is the one that failed. */
export function stackStates(stacks: readonly PlannedStack[], log: string, status: Job["status"], error?: string | null): StackState[] {
  if (status === "succeeded") return stacks.map(() => "measured");
  const lines = announced(log);
  const failed = stackFailures(stacks, error);
  const seen = stacks.map((st) => named(lines, st));
  const firstOpen = seen.indexOf(false);
  return stacks.map((_, i) => {
    if (failed[i] !== undefined) return "failed";
    if (seen[i]) return "measured";
    if (status === "queued") return "waiting";
    if (status === "running") return i === firstOpen ? "measuring" : "waiting";
    if (status === "failed" && i === firstOpen) return "failed";
    return "notMeasured";
  });
}

/** Time left as a readout: a number and its unit ("2" "min", "40" "s"); null before it can be judged, or while the run
    is slower than estimated (`OVERDUE`: no number is known until a stack finishes). */
export function leftReadout(seconds: number | null): { value: string; unit: string } | null {
  if (seconds === null || seconds < 0) return null;
  if (seconds < 60) return { value: String(Math.max(5, Math.round(seconds / 5) * 5)), unit: "s" };
  const min = Math.round(seconds / 60);
  return min < 60 ? { value: String(min), unit: "min" } : { value: (min / 60).toFixed(1), unit: "h" };
}

/** What a folder run that measured some files and not others says: how many it left out, of how many, and each file with why ("A/b.oib: ValueError: …"). */
export interface PartialRun {
  failed: number;
  of: number;
  files: string[];
}

/** A run that stopped because some files could not be measured but wrote its tables for the rest (it recorded itself); null for any other run. */
export function partialRun(job: Pick<Job, "status"> & Partial<Pick<Job, "error" | "record">>): PartialRun | null {
  const m = isIncomplete(job) ? PARTIAL_ERROR.exec(job.error!) : null;
  if (!m) return null;
  return { failed: Number(m[1]), of: Number(m[2]), files: job.error!.split("\n").slice(1).filter(Boolean) };
}

/** The screen's title: "Measuring 15 stacks", "Measured 15 stacks", "Measured 16 of 17 stacks", "Stopped after 6 of 15 stacks". */
export function runTitle(job: Pick<Job, "status" | "done" | "total"> & Partial<Pick<Job, "error" | "record">>, planned: number, noun = "stack"): string {
  const { done, total } = progress(job);
  const n = total ?? planned;
  const stacks = `${n} ${n === 1 ? noun : `${noun}s`}`;
  const partial = partialRun(job);
  if (partial) return `Measured ${partial.of - partial.failed} of ${partial.of} ${noun}s`;
  switch (job.status) {
    case "queued":
      return `Waiting to measure ${stacks}`;
    case "running":
      return n ? `Measuring ${stacks}` : "Measuring";
    case "succeeded":
      return n ? `Measured ${stacks}` : "Measured";
    case "failed":
      return "The run stopped with an error";
    default:
      return n ? `Stopped after ${done} of ${stacks}` : "Stopped";
  }
}
