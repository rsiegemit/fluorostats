// Facts a run records about its conditions (run_config.json): their order, which one
// is the control, and where each sample's stack lives.

import { type Analysis, ROLE, type Run, type Table } from "@/api/types";
import { isObj, planar } from "@/lib/record";
import { sampleNoun } from "@/lib/sampleNoun";
import { loadSettings } from "@/lib/settingsRequest";
import { isAnalysisId } from "@/lib/analyses";
import { measuresLeftOut } from "@/lib/dataNotes";
import { basename, namesApart } from "@/lib/format";
import { CONTROL_SERIES, cssVar, seriesHex } from "@/lib/color";
import { legacyGreys } from "@/lib/conditionTokens";
import { LABELS_WHY } from "@/lib/copy";
import { leftOutNoun } from "@/lib/leftOutNoun";
import { naturalCompare } from "@/lib/names";
import { orderedSeries } from "@/lib/series";
import type { ParentRun } from "@/features/commands/commandModel";

type Config = Run["config"];

/** The conditions as the run resolved them (resolved.groups, else the manifest's). */
function groupsOf(config: Config): Record<string, unknown>[] {
  const from = (o: unknown) => (isObj(o) && Array.isArray(o.groups) ? o.groups.filter(isObj) : []);
  const resolved = from(config?.resolved);
  return resolved.length ? resolved : from(config?.manifest);
}

/** A file's condition as a folder analysis's --condition-from names it (`cli_paths.CONDITION_FROM`). */
function conditionOfFile(path: string, from: unknown): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  if (from === "filename") return (parts.at(-1) ?? "").replace(/(\.ome)?\.[^.]+$/i, "");
  return parts.at(from === "grandparent" ? -3 : -2) ?? "";
}

/**
 * Condition names in the run's own order, so each condition keeps its colour everywhere:
 * a manifest's order; for a folder analysis, the conditions of the files it read in
 * natural order ("Day 2" before "Day 14"), as Experiment lists them.
 */
export function conditionOrder(config: Config, tableNames: readonly string[] = []): string[] {
  const named = groupsOf(config).flatMap((g) => (typeof g.name === "string" && g.name ? [g.name] : []));
  if (named.length) return named;
  const read = isObj(config?.files_read) && Array.isArray(config.files_read.files) ? config.files_read.files : [];
  const files = read.filter((f): f is string => typeof f === "string");
  // the table's own names when given: a file read through a link is recorded at its target, in another folder
  const names = tableNames.length ? tableNames : files.map((f) => conditionOfFile(f, config?.condition_from));
  const sorted = [...new Set(names)].filter(Boolean).sort(naturalCompare);
  // a dose or time series in its natural order (the base gel or control first), on every chart
  return orderedSeries(sorted, controlOf(config)) ?? sorted;
}

/**
 * The control condition the run names, if any: a `control` naming it (in the manifest or
 * as resolved), or a condition marked `control: true`. Null when the run names none, and
 * every condition then keeps its colour by order.
 */
export function controlOf(config: Config): string | null {
  for (const o of [config?.resolved, config?.manifest]) if (isObj(o) && typeof o.control === "string" && o.control) return o.control;
  const marked = groupsOf(config).find((g) => g.control === true);
  return typeof marked?.name === "string" ? marked.name : null;
}

/** The control's default greys as Experiment writes them when the user keeps it: the grey (--c-ctrl), and the older ones. */
// --legacy-control: the control's grey as Experiment wrote it before 2026-12, when --c-ctrl was darker; --legacy-paper-grey: the paper grey runs wrote before the figure palette's 2026-12 contrast check moved it (hc H-R1, L1);
// LEGACY_GREYS: the greys of the palettes runs wrote before (condition_colors.json `legacy`)
const controlGreys = () => [seriesHex()[CONTROL_SERIES], ...legacyGreys(), cssVar("--legacy-control").toLowerCase(), cssVar("--legacy-paper-grey").toLowerCase()];

/** The colours the user chose, by condition: each group marked `color_chosen` (`colors.COLOR_CHOSEN`, as the run's
    figures read it), and in a run written before the mark, a control given a colour other than its grey. A condition
    not named takes the board's colour; the control then takes the grey that suits the surface (screen or figure). */
export type ChosenColors = Readonly<Record<string, string>>;

export function chosenColors(config: Config): ChosenColors {
  const control = controlOf(config);
  return Object.fromEntries(
    groupsOf(config).flatMap((g) => {
      const hex = typeof g.color === "string" && /^#[0-9a-f]{6}$/i.test(g.color) ? g.color : null;
      if (!hex || typeof g.name !== "string") return [];
      const chosen = g.color_chosen === true || (g.color_chosen === undefined && g.name === control && !controlGreys().includes(hex.toLowerCase()));
      return chosen ? [[g.name, hex]] : [];
    }),
  );
}

/** The run a command started from one of its tables belongs to: its folder, control, condition order and the colours the user chose, so a figure keeps the run's colours. */
export const parentRunOf = (run: Pick<Run, "path" | "config">): ParentRun => ({
  path: run.path,
  control: controlOf(run.config),
  order: conditionOrder(run.config),
  chosen: chosenColors(run.config),
  tool: isAnalysisId(run.config?.tool) ? run.config.tool : null,
  leftOut: [...measuresLeftOut(run.config)],
  read: typeof run.config?.input_dir === "string" ? run.config.input_dir : undefined,
});

/**
 * The files a run read, as its record lists them: a manifest run's `stacks`, a folder run's `files`. Its stack count
 * when nothing else gives one (a folder run whose table is not in).
 */
export function filesReadOf(config: Config): string[] {
  const read = config?.files_read;
  if (!isObj(read)) return [];
  const list = Array.isArray(read.stacks) ? read.stacks : Array.isArray(read.files) ? read.files : [];
  return list.filter((p): p is string => typeof p === "string");
}

/** A stack file as its folder and name: "/d/Sample B/stack 2_2.oib" → "Sample B/stack 2_2". */
/** Files left out by their whole names ("stack 2_2.oib"), never without their format, so p.jpg and p.png stay two; a name
    two of them share, or a stack kept in the run has, keeps its folder ("Sample B/stack 2_2.oib") (r12 walk-4 L3, r15 walk G-1, r33 real-data N-1). */
const stackNames = namesApart;

/**
 * What the run records about its stacks beyond the manifest (the job's `flagged` and
 * `left_out`), as sentences for the run's header and record: possible extra fields it
 * still counted as samples, and stacks the user left out.
 */
export function stackNotes(job: { flagged?: readonly string[]; left_out?: readonly string[]; left_out_why?: Readonly<Record<string, string>> }, kind = "stack", kept: readonly string[] = []): string[] {
  const flagged = job.flagged ?? [];
  const gone = job.left_out ?? [];
  const one = flagged.length === 1;
  // "image" for a run of single 2D images, as its header counts them (r14 ood L10)
  const noun = leftOutNoun(gone, job.left_out_why, kind);
  return [
    ...(flagged.length ? [`${flagged.length} ${one ? "sample looked like an extra field but was counted as a sample" : "samples looked like extra fields but were counted as samples"}: ${flagged.join(", ")}.`] : []),
    ...(gone.length ? [`${gone.length} ${gone.length === 1 ? `${noun} was` : `${noun}s were`} left out: ${stackNames(gone, kept).join(", ")}.`] : []),
  ];
}

/** A run header's note: one line, and what it names behind a disclosure: a sentence, or a list read one item a line. */
interface HeaderNote {
  summary: string;
  detail: string | readonly string[];
  chosen?: boolean;
}

/** A reason a file could not be used ("could not be read: …", "could not be measured: …"), as the experiment records it. */
const UNUSABLE = /^could not be (read|measured)\b/;

/** What the unusable files have in common, for the header: "could not be read", "could not be measured", or both. */
function unusableWords(paths: readonly string[], why: Readonly<Record<string, string>>): string {
  const kinds = new Set(paths.map((p) => UNUSABLE.exec(why[p] ?? "")?.[1] ?? "either"));
  return kinds.size === 1 && !kinds.has("either") ? `could not be ${[...kinds][0]}` : "could not be read or measured";
}

/**
 * The same notes as one-line warnings for the run's header, each with the files it names to disclose, one a line: a
 * reason every one of them shares said once before them, else each with its own, those of one reason together. Files
 * are counted by their kind: label images as such, else `noun` ("image" for a run of single 2D images) (r13 walk-4 N7).
 */
export function stackWarnings(job: { flagged?: readonly string[]; left_out?: readonly string[]; skipped?: readonly string[]; left_out_why?: Readonly<Record<string, string>> }, noun = "stack", kept: readonly string[] = []): HeaderNote[] {
  const flagged = job.flagged ?? [];
  // a run read from its record alone names its left-out stacks by their reasons
  const why = job.left_out_why ?? {};
  // a file that could not be read or measured, unless its record says it was left out for another reason (in no condition)
  const skipped = (job.skipped ?? []).filter((p) => why[p] === undefined || UNUSABLE.test(why[p]));
  const chosen = (job.left_out ?? Object.keys(why)).filter((p) => !skipped.includes(p));
  const s = (n: number) => (n === 1 ? "" : "s");
  // a file that could not be read or measured is no stack: called a file (r14 walk-1 N-3)
  const count = (paths: readonly string[], unusable = false) =>
    `${paths.length} ${paths.every((p) => why[p] === LABELS_WHY) ? "label image" : unusable ? "file" : leftOutNoun(paths, why, noun)}${s(paths.length)}`;
  // each file with why it was left out, when the run recorded it (an older job did not); a shared reason said once
  const named = (paths: readonly string[]): string[] => {
    const names = stackNames(paths, kept);
    const reasons = [...new Set(paths.map((p) => why[p] ?? ""))];
    if (reasons.length === 1) return [...(reasons[0] && reasons[0] !== LABELS_WHY ? [`${reasons[0].charAt(0).toUpperCase()}${reasons[0].slice(1)}:`] : []), ...names];
    return reasons.flatMap((r) => paths.flatMap((p, i) => ((why[p] ?? "") === r ? [r ? `${names[i]} (${r})` : names[i]!] : [])));
  };
  return [
    ...(flagged.length ? [{ summary: `${flagged.length} possible extra field${s(flagged.length)} counted as sample${s(flagged.length)}`, detail: flagged.join(", ") }] : []),
    // left out by choice: a plain note, never the warning an unreadable file gets (r10 injection L5/I6)
    ...(chosen.length ? [{ summary: `${count(chosen)} left out`, detail: named(chosen), chosen: true }] : []),
    // left out because it could not be read or measured: the warning, with its reason
    ...(skipped.length ? [{ summary: `${count(skipped, true)} left out (${unusableWords(skipped, why)})`, detail: named(skipped) }] : []),
  ];
}

/** What a run's record alone says of the stacks left out (a run no job of this app ran): why each was left out
    (`left_out_why`) and those it could not measure (`skipped`), for `stackWarnings`. */
export function leftOutOfRecord(config: Config): { left_out_why: Record<string, string>; skipped: string[] } {
  const why = isObj(config?.left_out_why) ? config.left_out_why : {};
  const skipped = Array.isArray(config?.skipped) ? config.skipped : [];
  return {
    left_out_why: Object.fromEntries(Object.entries(why).filter((e): e is [string, string] => typeof e[1] === "string")),
    skipped: skipped.filter((p): p is string => typeof p === "string"),
  };
}

/** Why λ fitted without a blank reads long: said on the run and in its Methods. */
/** The no-blank note of a depth run with no accepted λ: only the AUC carries the background. */
const NO_BLANK_AUC = "No blank (no-dye) stack was subtracted, so each profile and its AUC keep the background. Compare conditions imaged alike.";

const NO_BLANK_LAMBDA =
  "No blank (no-dye) stack was subtracted, so each profile keeps its background: a level that does not fall with depth flattens the decay, and λ comes out longer than the dye's own. The AUC carries the same background. Compare conditions imaged alike, and add a blank for λ itself.";

/**
 * When some conditions had a blank stack subtracted and others had none: a warning naming
 * those without, whose values are not background-subtracted. Empty otherwise.
 */
/** Which conditions the run subtracted a blank from: all, some or none (a group's `background`). */
export function blankUse(config: Config): "all" | "some" | "none" {
  const groups = groupsOf(config);
  const blanked = groups.filter((g) => (Array.isArray(g.background) ? g.background.length > 0 : !!g.background)).length;
  return blanked === 0 ? "none" : blanked === groups.length ? "all" : "some";
}

/** Whether a depth run's per-sample table holds an accepted λ: unknown (true) without the table or its column. */
function anyLambda(perSample: Pick<Table, "columns" | "rows"> | null): boolean {
  const i = perSample ? perSample.columns.indexOf("lambda_um") : -1;
  return i < 0 || perSample!.rows.some((r) => typeof r[i] === "number" && Number.isFinite(r[i]));
}

/**
 * Warnings on the run's blanks; "λ is biased high" only when the run has a λ to bias (`perSample`'s accepted fits).
 * `fitsWindows`: the run's analysis fits each stack's profile over depth (its catalog flag), where a missing blank biases the fit.
 */
export function blankWarnings(config: Config, perSample: Pick<Table, "columns" | "rows"> | null = null, fitsWindows = false): { summary: string; detail: string }[] {
  const groups = groupsOf(config);
  const has = (g: Record<string, unknown>) => (Array.isArray(g.background) ? g.background.length > 0 : typeof g.background === "string" && g.background !== "");
  const without = groups.filter((g) => !has(g)).map((g) => String(g.name ?? ""));
  // a depth run with no blank at all: the background stays in every profile, and λ reads long
  if (without.length && without.length === groups.length && fitsWindows)
    return anyLambda(perSample) ? [{ summary: "No blank: λ is biased high", detail: NO_BLANK_LAMBDA }] : [{ summary: "No blank subtracted", detail: NO_BLANK_AUC }];
  if (!without.length || without.length === groups.length) return [];
  const one = without.length === 1;
  return [{ summary: `${without.length} condition${one ? "" : "s"} without a blank`, detail: `${without.join(", ")}: not background-subtracted, unlike the others` }];
}

/**
 * The Live/Dead stacks whose live or dead channel no dye name showed (run_config's
 * `channel_flags`, from `viability.channel_note`), split by whether they entered the means and
 * tests (primary) or were kept out (aux). Empty when the run had none.
 */
export function channelFlagWarnings(config: Config): { summary: string; detail: string }[] {
  const flags = Array.isArray(config?.channel_flags) ? config.channel_flags.filter(isObj) : [];
  const line = (f: Record<string, unknown>) => `${String(f.group ?? "")} › ${String(f.stack ?? "")}: ${String(f.note ?? "")}`;
  const counted = flags.filter((f) => f.role !== ROLE.aux);
  const kept = flags.filter((f) => f.role === ROLE.aux);
  // a run of single planes counts images, never stacks (r15 Live/Dead R15-6)
  const noun = sampleNoun(null, isObj(config) && planar(config));
  const one = (n: number) => (n === 1 ? noun : `${noun}s`);
  const stain = (of: Record<string, unknown>[]) => `no ${missingStains(of)} stain named`;
  return [
    ...(counted.length ? [{ summary: `${counted.length} ${one(counted.length)} counted in the statistics ${counted.length === 1 ? "has" : "have"} ${stain(counted)}`, detail: counted.map(line).join("; ") }] : []),
    ...(kept.length ? [{ summary: `${kept.length} ${one(kept.length)} left out of the statistics ${kept.length === 1 ? "has" : "have"} ${stain(kept)}`, detail: kept.map(line).join("; ") }] : []),
  ];
}

/** Which stains the flags' notes say no channel name shows ("a dead dye", "a live or dead dye", `viability.channel_note`): "dead", "live", or both. */
function missingStains(flags: readonly Record<string, unknown>[]): string {
  const roles = new Set(flags.flatMap((f) => /shows an? (live or dead|live|dead) dye/.exec(String(f.note ?? ""))?.[1]?.split(" or ") ?? ["live", "dead"]));
  return roles.size === 1 ? [...roles][0]! : "live or dead";
}

/** A condition's blanks (its background is a path or a list of them). */
const blanksOf = (background: unknown): string[] => (Array.isArray(background) ? background : [background]).filter((b): b is string => typeof b === "string" && b !== "");

/**
 * How the run measured one of its stacks, as Explore's settings, for "Open in Explore": the
 * form values the run recorded (a manifest run's `resolved`, a folder run's own switches with
 * an inverted one turned back), the stack's blank (its condition's first; undefined for an
 * analysis that takes none), all its condition's blanks when there are several, and the run's name.
 */
export function runSettingsFor(analysis: Analysis, run: Pick<Run, "path" | "config">, stack: string) {
  const config = run.config;
  const resolved = isObj(config?.resolved) ? config.resolved : {};
  const flat = (p: Analysis["params"][number]) => {
    const v = config?.[p.name];
    return v === undefined ? [] : [[p.name, p.invert && typeof v === "boolean" ? !v : v] as const];
  };
  const values: Record<string, unknown> = analysis.input === "manifest" ? loadSettings(analysis, resolved) : Object.fromEntries(analysis.params.flatMap(flat));
  const group = groupsOf(config).find((g) => Array.isArray(g.stacks) && g.stacks.some((st) => isObj(st) && st.path === stack));
  const name = typeof resolved.title === "string" && resolved.title ? resolved.title : basename(run.path);
  const blanks = blanksOf(group?.background);
  // several blanks: the run subtracted their mean, which the preview takes as `blanks`; the first stands for them in the picker
  return { values, blank: analysis.uses_blank ? (blanks[0] ?? null) : undefined, blanks: analysis.uses_blank && blanks.length > 1 ? blanks : undefined, name };
}

/** Each sample's stack file by its label, for "Open in Explore". */
export function stackPaths(config: Config): Map<string, string> {
  // by condition and label: "sample 1" in every condition is the norm in a hand-written manifest, never one stack
  return new Map(
    groupsOf(config).flatMap((g) =>
      (Array.isArray(g.stacks) ? g.stacks.filter(isObj) : []).flatMap((st) => (typeof st.label === "string" && typeof st.path === "string" ? [[stackKey(String(g.name ?? ""), st.label), st.path] as const] : [])),
    ),
  );
}

/** A stack's key in `stackPaths`: its condition and its label, which together name one stack. */
export const stackKey = (group: string, label: string) => `${group}\u0000${label}`;
