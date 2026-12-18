// The files and conditions a run's record says it read, and what it noted of them: blanks left out or too short,
// Live/Dead channels taken by position, files left out by the run.

import { ROLE } from "@/api/types";
import { commonFolder } from "./format";
import { isBlankName } from "./names";
import { isObj, str, type Obj } from "./jsonValues";
import { autoLeftOutOf } from "./recordLeftOut";
import type { Condition, ShortBlank, SizedBlank } from "./recordView";

/** Two recorded numbers under `a` and `b` of an object, or null. */
export function pairOf<A extends string, B extends string>(v: unknown, a: A, b: B): Record<A | B, number> | null {
  return isObj(v) && typeof v[a] === "number" && typeof v[b] === "number" ? ({ [a]: v[a], [b]: v[b] } as Record<A | B, number>) : null;
}

/** The roles a Live/Dead channel note (`viability.channel_note`) says were taken by position: "no channel name shows a live or dead dye". */
const rolesOfNote = (note: string): string[] => ["live", "dead"].filter((role) => new RegExp(`shows an? (?:\\w+ or )?${role}\\b`).test(note));

/** Whether the run recorded every condition as read from the file names, as `--condition-from filename` does. */
export const byFileName = (conditions: readonly Condition[]) => conditions.length > 0 && conditions.every((c) => c.namedBy === "filename");

export function conditionsOf(resolved: Obj | null): Condition[] {
  const groups = resolved?.groups;
  if (!Array.isArray(groups)) return [];
  return groups.filter(isObj).map((g) => {
    const stacks = Array.isArray(g.stacks) ? g.stacks.filter(isObj) : [];
    const aux = stacks.filter((s) => s.role === ROLE.aux).length;
    const bg = g.background;
    return {
      name: str(g.name) ?? "",
      primary: stacks.length - aux,
      aux,
      background: typeof bg === "string" ? [bg] : Array.isArray(bg) ? bg.filter((b): b is string => typeof b === "string") : [],
      ...(typeof g.named_by === "string" && { namedBy: g.named_by }),
      ...((g.control === true || (typeof resolved?.control === "string" && resolved.control === g.name)) && { control: true }),
    };
  });
}

/** Every stack and blank path a manifest's conditions list. */
const groupPaths = (resolved: Obj | null): string[] =>
  (Array.isArray(resolved?.groups) ? resolved.groups.filter(isObj) : []).flatMap((g) => [
    ...(Array.isArray(g.stacks) ? g.stacks.filter(isObj) : []).flatMap((x) => str(x.path) ?? []),
    ...(typeof g.background === "string" ? [g.background] : strings(g.background)),
  ]);

export const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((p): p is string => typeof p === "string") : []);

/** What the run's files were taken as: those left out as blanks (--leave-out), and those named like blanks yet measured as samples
    (only a name that says no dye: a "control" is a sample, never called blank-named); and the stacks of a depth run deeper
    than, or of another size than, their blank; and the dataset's folder the blanks are named within. */
export const blankChoices = (config: Obj, filesRead: Obj, resolved: Obj | null) => ({
  datasetFolder: str(config.input_dir) ?? commonFolder([...Object.values(filesRead).flatMap(strings), ...groupPaths(resolved)]),
  blanksLeftOut: strings(config.blanks_left_out),
  samplePaths: [...strings(filesRead.files), ...strings(filesRead.stacks)],
  blankNamedSamples: [...strings(filesRead.files), ...strings(filesRead.stacks)].filter(isBlankName),
  shortBlanks: shortBlanksOf(config.blank_shorter_than_stacks),
  sizedBlanks: sizedBlanksOf(config.blank_size_differs),
  channelFlags: (Array.isArray(config.channel_flags) ? config.channel_flags.filter(isObj) : []).map((f) => ({
    stack: str(f.stack) ?? "",
    kept: f.role !== ROLE.aux,
    roles: rolesOfNote(str(f.note) ?? ""),
    ...(isObj(f.taken) ? { taken: Object.fromEntries(Object.entries(f.taken).filter(([, v]) => typeof v === "number")) } : {}),
  })),
  channelGuesses: (Array.isArray(config.channel_guesses) ? config.channel_guesses.filter(isObj) : []).map((g) => ({
    stack: str(g.stack) ?? "",
    roles: isObj(g.guessed) ? Object.fromEntries(Object.entries(g.guessed).filter(([k, v]) => (k === "live" || k === "dead") && typeof v === "string")) : {},
  })),
  slices: pairOf(config.n_slices, "min", "max"),
  stackDepths: pairOf(config.stack_depth_um, "shallowest", "deepest"),
  windowsFittedTo: typeof config.auc_windows_fitted_to_um === "number" ? config.auc_windows_fitted_to_um : null,
  labelsLeftOut: strings(config.label_images_left_out),
  autoLeftOut: autoLeftOutOf(config.left_out_auto, [...Object.keys(isObj(config.left_out_why) ? config.left_out_why : {}), ...strings(config.skipped)]),
  auxNotMeasured: (Array.isArray(config.extra_fields_not_measured) ? config.extra_fields_not_measured.filter(isObj) : []).map((f) => ({ file: str(f.file) ?? "", error: str(f.error) ?? "" })),
});

function shortBlanksOf(v: unknown): ShortBlank[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).flatMap((r) =>
    typeof r.blank_depth_um === "number" && typeof r.stack_depth_um === "number"
      ? [{ group: str(r.group) ?? "", stack: str(r.stack) ?? "", blankDepth: r.blank_depth_um, stackDepth: r.stack_depth_um }]
      : [],
  );
}

/** A (Y, X) size of two numbers, or null. */
const sizeOf = (v: unknown): [number, number] | null =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number") ? [v[0] as number, v[1] as number] : null;

function sizedBlanksOf(v: unknown): SizedBlank[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).flatMap((r) => {
    const stackYX = sizeOf(r.stack_yx);
    const blankYX = sizeOf(r.blank_yx);
    return stackYX && blankYX ? [{ group: str(r.group) ?? "", stack: str(r.stack) ?? "", stackYX, blankYX }] : [];
  });
}
