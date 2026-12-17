// run_config.json in plain words: what ran, with which settings, on which files,
// in which environment. The Methods paragraph built from it is `methodsParagraph`.

import { ROLE, type Param } from "@/api/types"; import { PLANES_WORDS } from "@/api/planes"; // prettier-ignore
import { asFinite, commonFolder, upperFirst, withoutAside } from "./format";
import { kindLabel } from "./kindLabel";
import { omnibusMinGroups } from "./omnibusMin";
import { isPlaceholderChannel } from "./channelName";
import { metricInfo, namedCondition, shownUnits } from "./metrics";
import { TOOLS } from "./tools";
import { pyG, windowLabelOf, windowTitle } from "./windows";
import { isObj, str, type Json, type Obj } from "./jsonValues";
import { autoLeftOutOf, type AutoLeftOut, type SkippedFile } from "./recordLeftOut";
import { columnLabel } from "./columnLabel";
import { countsObjects, deviceWords, GPU_FACTS, gpuOf, unreadSeed } from "./recordCompute";
import { isBlankName } from "./names";

/** The record keys naming stacks a finished run did not measure (`report.MISSED_KEYS`). */
const MISSED_KEYS = ["failures", "skipped"] as const;

/** Whether a run's record names stacks it finished without: its status "incomplete" then says so (the failures notice,
    or Methods for those a rerun left out, names them), not that the run stopped with outputs missing. */
export const namesMissed = (config: Record<string, unknown>): boolean => MISSED_KEYS.some((k) => Array.isArray(config[k]) && config[k].length > 0);

export { isObj, str, type Obj } from "./jsonValues";
export { type AutoLeftOut, type AutoLeftOutWhy, type SkippedFile, withoutLeftOut, withoutSkipped } from "./recordLeftOut";

export interface Setting {
  key: string;
  label: string;
  value: string;
}

export interface Condition {
  name: string;
  primary: number;
  aux: number;
  background: string[];
  /** The condition the user named the control (a reference for display: grey, the others set against it); never changes a test. */
  control?: boolean;
  /** The files its time points are of, when a time-lapse's time points were counted as samples (`primary` then counts time points). */
  files?: number;
  /** How its name was read, when the run recorded it (`cli_paths.NAMED_BY`: "filename", as `--condition-from filename`). */
  namedBy?: string;
}

export interface RecordView {
  tool: string | null;
  toolLabel: string;
  complete: boolean;
  version: string | null;
  commit: string | null;
  python: string | null;
  /** The GPU the run computed on, its name and library versions in words (`backend.record`); null for a run on the CPU. */
  gpu: string | null;
  manifest: string | null;
  title: string | null;
  settings: Setting[];
  conditions: Condition[];
  /** `measured`: the entries the record lists, a container or plane folder once per image it holds (`paths` names each once). */
  inputs: { label: string; paths: string[]; measured?: number }[];
  outputDir: string | null;
  /** A repeat of another run at another value of one setting: that setting and value in words ("Sensitivity 1.3"),
      and the results folder of the run it repeats; null for any other run (r13 walk-3 R13-7). */
  sweep: { at: string; parent: string | null } | null;
  packages: [string, string][];
  readers: [string, boolean][];
  /** The recorded channel names, by index. */
  channelNames: string[];
  /** A blank (no-dye) stack was subtracted: a condition or the files read name one. */
  blanked: boolean;
  /** How many blank files the files read name: the blanks of a record with no conditions of its own (an Explore preview), averaged when several. */
  blankFiles: number;
  /** When others had a blank, the conditions that had none, so were not background-subtracted. */
  unblanked: string[];
  /** Files a folder run found but left out of its samples, chosen as blanks before the run (`--leave-out`; their paths). */
  blanksLeftOut: string[];
  /** Files a run found but could not measure (its failures.csv, by name): never counted as measured. Not in run_config.json: the caller gives them. */
  skipped?: readonly SkippedFile[];
  /** Files measured as samples whose names look like blanks (no-dye controls): kept as samples (their paths). */
  blankNamedSamples: string[];
  /** The stacks the run read as samples (`files_read`), so a left-out file named like one is said with its folder. */
  samplePaths: string[];
  /** Stacks of a depth run deeper than their blank reaches: past it, the blank's last level was subtracted. */
  shortBlanks: ShortBlank[];
  /** Stacks of a depth run whose blank was imaged at another (Y, X) size: only its per-slice level was subtracted. */
  sizedBlanks: SizedBlank[];
  /** Live/Dead stacks whose live or dead channel no dye name identified (`channel_flags`): taken by position. */
  channelFlags: ChannelFlag[];
  /** Live/Dead stacks whose live or dead channel only a laser line or colour named (`channel_guesses`): a guess. */
  channelGuesses: ChannelGuess[];
  /** The fewest and most z slices of a run's stacks (`n_slices`; 1: single planes); null when not recorded. */
  slices: { min: number; max: number } | null;
  /** The shallowest and deepest measured stack of a depth run, in µm (`stack_depth_um`); null when not recorded. */
  stackDepths: { shallowest: number; deepest: number } | null;
  /** The depth (µm) a depth run's AUC windows were fitted to, its shallowest counted stack (`auc_windows_fitted_to_um`); null when not fitted or not recorded. */
  windowsFittedTo: number | null;
  /** Files a folder run left out of its samples as label images or masks (`label_images_left_out`; their paths). */
  labelsLeftOut: string[];
  /** Files a folder run left out by itself (`left_out_auto`, `cli_paths.find_samples`): each file, why, and the copy measured in its place. */
  autoLeftOut: AutoLeftOut[];
  /** Extra fields (never in the statistics) a run could not measure (`extra_fields_not_measured`): each file and why. */
  auxNotMeasured: { file: string; error: string }[];
  /** Stacks the user left out of the experiment before it ran (the job's `left_out`; paths). Not in run_config.json: the caller gives them. */
  leftOut?: readonly string[];
  /** How many of a depth run's measured stacks had λ beyond the depths sampled (right-censored); null when not read. Not in run_config.json. */
  censored?: number | null;
  /** The fewest z slices of a depth run's measured stacks (its per-stack table's `n_slices`); null when not read. Not in run_config.json. */
  fewestSlices?: number | null;
  /** How many of a depth run's measured stacks had no accepted λ fit (λ beyond the stack aside), of how many; null when not read. Not in run_config.json. */
  rejected?: { n: number; of: number } | null;
  /** The dataset's folder (the input folder, else the deepest folder holding every stack and blank), which the Record's blank names are relative to; null when none is shared. */
  datasetFolder?: string | null;
  /** The channels a 2D or 3D run left to itself measured, by name (its per-sample table's `channel_used`). Not in run_config.json. */
  channelsUsed?: readonly string[];
  /** Each condition's n as the run's per-sample table counts it (primary rows); a folder run's record does not say. Not in run_config.json. */
  counted?: readonly (readonly [string, number])[];
  /** Each condition's files, when the run counted a time-lapse's time points as samples (its per-sample table). Not in run_config.json. */
  countedFiles?: readonly (readonly [string, number])[];
}

/** A Live/Dead stack whose channels were taken by position; `kept` when it entered the means and tests (role primary). */
export interface ChannelFlag {
  stack: string;
  kept: boolean;
  /** The roles taken by position ("live", "dead"), as its note says; empty when the note does not say. */
  roles: string[];
  /** The channel each role was taken from (index), when known (a preview's warning says it). */
  taken?: Partial<Record<"live" | "dead", number>>;
}

/** A Live/Dead stack whose live or dead channel only a laser line or colour named ("488 nm"): each such role and its channel's name. */
export interface ChannelGuess {
  stack: string;
  roles: Partial<Record<"live" | "dead", string>>;
}

/** Two recorded numbers under `a` and `b` of an object, or null. */
function pairOf<A extends string, B extends string>(v: unknown, a: A, b: B): Record<A | B, number> | null {
  return isObj(v) && typeof v[a] === "number" && typeof v[b] === "number" ? ({ [a]: v[a], [b]: v[b] } as Record<A | B, number>) : null;
}

/** The roles a Live/Dead channel note (`viability.channel_note`) says were taken by position: "no channel name shows a live or dead dye". */
const rolesOfNote = (note: string): string[] => ["live", "dead"].filter((role) => new RegExp(`shows an? (?:\\w+ or )?${role}\\b`).test(note));

/** A stack deeper than its blank (depth µm from the surface). */
export interface ShortBlank {
  group: string;
  stack: string;
  blankDepth: number;
  stackDepth: number;
}

/** A stack whose blank was imaged at another size ((Y, X) pixels of each). */
export interface SizedBlank {
  group: string;
  stack: string;
  stackYX: [number, number];
  blankYX: [number, number];
}

/** Names for recorded keys that no catalog setting names (driver-recorded facts, CLI-only options).
    A setting the catalog names is always labelled by the catalog, as the form labels it. */
export const RECORD_LABELS: Record<string, string> = {
  plot_order: "Plots: condition order",
  plot_colors: "Plots: condition colours",
  plot_percent: "Plots: fractions in %",
  pruning: "Pruning",
  ch_override: "Channel override",
  count_seg_method: "Counting threshold",
  device: "Computed on",
  input_dir: "Input folder",
  pred: "Segmentation",
};

/** Settings whose empty value means none was used: "None", never "Automatic". */
const NONE_WHEN_EMPTY = new Set(["against"]);

/** Driver-recorded keys whose value is a choice of a catalog setting: said in that setting's words ("otsu" → "Otsu"). */
const CHOICE_OF: Record<string, string> = { count_seg_method: "method" };

/** Driver-recorded keys that repeat a catalog setting: hidden when the catalog shows that setting. */
const TWIN_OF: Record<string, string> = { pruning: "prune", ch_override: "channel" };

const UNITS: Record<string, string> = {
  large_diameter_um: "µm",
  min_diameter_um: "µm",
  background_sigma_um: "µm",
  split_min_distance_um: "µm",
  smooth_sigma_um: "µm",
  min_branch_length: "µm",
  local_block_um: "µm",
  bg_radius_um: "µm",
  min_size_um3: "µm³",
  min_size_um2: "µm²",
  seed_sigma_um: "µm",
  sigma: "px",
  bg_radius: "px",
};

/** Steps a 0 switches off (no smoothing, no background subtraction, no splitting, no pruning, no local threshold): said "Off", never "0 µm". */
const ZERO_IS_OFF = new Set(["sigma", "bg_radius", "split_min_distance_um", "smooth_sigma_um", "min_branch_length", "local_block_um", "bg_radius_um", "min_size_um3", "min_size_um2"]);

/** What a manifest keeps and the record has again beside it, said once: how the run read its files (`manifest.READING_FIELDS`)
 * the dataset folder it was filled from (`run_record`'s `data_folder`) and the device it computed on (`backend.record`). */
const BESIDE_MANIFEST = new Set(["time_points", "pixel_size_um", "z_step_um", "planes", "data_folder", "device"]);

/** Keys that are not settings: identity, inputs, outputs, bookkeeping. */
const NOT_SETTINGS = new Set([
  "figure_labels", // the names the run's figures gave each condition: output, not a setting
  "mip_columns", // the projection columns a Live/Dead run wrote: output, not a setting
  "unmatched", // a scoring run's images with no partner: said with its scores (`pairingNote`), never as a setting
  "sweep", // what a repeat changed and of which run: said in words with the run (`RecordView.sweep`)
  "tool",
  "status",
  "manifest",
  "resolved",
  "files_read",
  "_environment",
  "groups",
  "title",
  "output_dir",
  "input_path",
  "output_path",
  "overwrite",
  "channel_names",
  "windows", // the depth driver's normalised copy of auc_windows_um
  "channel_flags",
  "channel_guesses", // facts about the stacks, said in Methods
  "n_slices",
  "stack_depth_um",
  "auc_windows_fitted_to_um",
  "label_images_left_out",
  "left_out_auto", // files the run left out by itself: shown as a notice and in Methods
  "label_images", // which of them a folder run left out: said with the files left out
  "blanks_left_out", // facts about the files, not settings: shown as notices and in Methods
  "blank_shorter_than_stacks",
  "blank_size_differs",
  "notes", // what the run noted on its data: said as notes on the data and in Methods, never as a setting
  "workers_auto", // the stacks at once the run chose (`--workers auto`): said with their count, "Automatic (8)" (r15 walk-6 L20)
  "failures", // the files it could not measure: said as skipped, never as a setting
  "extra_fields_not_measured", // extra fields it could not measure: said in Methods, never as a setting
  "contrast_rows", // the rows the run's contrasts tested, which `fluorostats stats` reads: bookkeeping, not a setting
  "rows_from", // the run record a stats run took those rows from: said by its where filters
  "n_per_group", // a figure's n for each group: said by measure and group (`sizeSettings`)
  ...GPU_FACTS, // the GPU a run computed on, said with its device: "GPU (NVIDIA H100; …)"
]);

/** A recorded key in words: the catalog's label when a catalog setting names it (`params`), else `RECORD_LABELS`, else humanised. */
export function settingLabel(key: string, params?: ParamsByName): string {
  const leaf = key.split(".").pop() ?? key;
  const known = params?.get(leaf)?.label ?? RECORD_LABELS[leaf];
  const text = known ?? leaf.replace(/_um$/, "").replace(/_/g, " ");
  const label = upperFirst(text);
  const parent = key.includes(".") ? key.split(".")[0] : null;
  return parent && parent !== "params" && parent !== "seg" ? `${label} (${parent})` : label;
}

/** Switches the drivers record that read better as a phrase than as Yes/No: [on, off]. */
const SWITCH_PHRASES: Record<string, [string, string]> = {
  figures: ["Drawn for every stack", "Not drawn"],
  fit_offset: ["With an additive offset", "Without an offset"],
  parametric: ["Also run", "Not run"],
};

/** The sizes the user gives for files without one: in µm whatever the run measured in (never "0.5 slices", r35 real-data D1).
    A volume limit too: the voxels it came to on files with no size are its `um_in_pixels` note's, at the z-step a stack
    recorded (50 µm³ came to 25 voxels at 2 µm per slice), never "50 voxels" (r40 NL-A). */
const GIVEN_SIZES = new Set(["pixel_size_um", "z_step_um", "min_size_um3"]);
const unitShown = (leaf: string, unit: string, asGiven = false) => (asGiven || GIVEN_SIZES.has(leaf) ? unit : shownUnits(unit));

/** A setting value in words: windows as ranges, switches as phrases, lists joined; with `asGiven`, in the units it was given in
    (µm), never those a run of uncalibrated files shows. */
export function settingValue(key: string, v: Json, asGiven = false): string {
  const leaf = key.split(".").pop() ?? key;
  const unit = UNITS[leaf] ?? (leaf.endsWith("_um") ? "µm" : "");
  // in pixels while a run of uncalibrated files shows (`shownUnits`)
  const withUnit = (s: string) => (unit ? `${s} ${unitShown(leaf, unit, asGiven)}` : s);
  if (v === null) return NONE_WHEN_EMPTY.has(leaf) ? "None" : "Automatic";
  if (v === 0 && ZERO_IS_OFF.has(leaf)) return "Off";
  if (typeof v === "boolean") {
    const phrase = SWITCH_PHRASES[leaf];
    return phrase ? phrase[v ? 0 : 1] : v ? "On" : "Off";
  }
  if (typeof v === "number") return leaf === "downsample_xy" ? `${v}×` : withUnit(Number.isInteger(v) ? String(v) : pyG(v));
  // a tile grid as rows × columns ("5,5" → "5 × 5")
  if (leaf === "tile_grid" && typeof v === "string" && /^\s*\d+\s*,\s*\d+\s*$/.test(v)) return v.split(",").map((x) => x.trim()).join(" × ");
  if (typeof v === "string") return leaf === "planes" ? (PLANES_WORDS[v] ?? v) : v;
  // an empty list (no retention depths asked for) is none, not a unit alone
  if (Array.isArray(v) && v.length === 0) return "None";
  if (leaf === "auc_windows_um" && Array.isArray(v)) {
    return shownUnits(v.map((w) => windowTitle(windowLabelOf(w) ?? JSON.stringify(w))).join(", "));
  }
  if (Array.isArray(v) && v.every((x) => typeof x === "number" || typeof x === "string")) return withUnit(v.join(", "));
  return JSON.stringify(v);
}

/** The analysis form's settings by name (to label a record as the form did). */
type ParamsByName = ReadonlyMap<string, Param>;

/** Channel settings whose empty value switches the measure off, not leaves the channel to the run. */
const OFF_WHEN_EMPTY = new Set(["associate_channel"]);

const channelText = (v: Json, names: readonly string[], leaf = ""): string => {
  if (v === null && OFF_WHEN_EMPTY.has(leaf)) return "Off";
  // the quant commands record --channel as typed: "1" is a channel's place, not a name
  if (typeof v === "string" && /^\d+$/.test(v)) return channelText(Number(v), names);
  if (typeof v !== "number") return v === null ? "Chosen automatically" : settingValue("channel", v);
  const name = names[v];
  // as the settings form names it: the dye, else its place counted from 1 (a reader's "Ch2" is no dye)
  return name && !isPlaceholderChannel(name) ? name : `Channel ${v + 1}`;
};

/** One recorded setting, labelled as the analysis form labels it (catalog `Param`), else humanised; `asGiven` as `settingValue`. */
export function describeSetting(key: string, v: Json, params?: ParamsByName, channelNames: readonly string[] = [], asGiven = false): Setting {
  const leaf = key.split(".").pop() ?? key;
  const param = params?.get(leaf);
  const chosen = params?.get(CHOICE_OF[leaf] ?? "")?.choice_labels?.[typeof v === "string" ? v : ""];
  if (!param && chosen) return { key, label: settingLabel(key, params), value: withoutAside(chosen) };
  if (!param) {
    const value = /(^|_)channel$/.test(leaf) ? channelText(v, channelNames, leaf) : settingValue(key, v, asGiven);
    return { key, label: settingLabel(key, params), value };
  }
  let value: string;
  if (param.kind === "channel") value = channelText(v, channelNames, leaf);
  else if (param.kind === "boolean" && typeof v === "boolean") value = (param.invert ? !v : v) ? "On" : "Off";
  else if (param.kind === "choice" && typeof v === "string") value = param.choice_labels?.[v] ?? v.charAt(0).toUpperCase() + v.slice(1);
  // measures by their names, never their column ids ("Signal left at 240 µm", not "retention_240um") (r15 paper N25)
  else if (param.kind === "metrics" && Array.isArray(v)) value = v.map((m) => metricInfo(String(m)).label).join("; ");
  else if (v === 0 && ZERO_IS_OFF.has(leaf)) value = "Off";
  else if (typeof v === "number" && param.unit) value = param.unit === "×" ? `${v}×` : `${v} ${unitShown(leaf, param.unit, asGiven)}`;
  else value = settingValue(key, v, asGiven);
  return { key, label: param.label, value };
}

/** The channel settings a run left to itself ("Chosen automatically"), named by the channels its per-stack table
    says each stack used (`live_channel_name`, `dead_channel_name`), and how: by name, or by position in the stacks its
    notes flag (`ChannelFlag`); `settings` itself when the table was not read. */
export function withChosenChannels(settings: Setting[], used: { live: readonly string[]; dead: readonly string[]; channel?: readonly string[] } | null, flags: readonly ChannelFlag[]): Setting[] {
  if (!used) return settings;
  return settings.map((s) => {
    // the one channel a 2D or 3D run measured, chosen by the run (`channel_used`)
    if (s.key === "channel" && s.value === "Chosen automatically" && used.channel?.length) return { ...s, value: `${used.channel.join(", ")} (chosen automatically)` };
    const role = s.key === "live_channel" ? "live" : s.key === "dead_channel" ? "dead" : null;
    const names = role ? used[role] : [];
    if (!role || s.value !== "Chosen automatically" || names.length === 0) return s;
    const byPlace = flags.filter((f) => !f.roles.length || f.roles.includes(role)).length;
    const how = byPlace ? `taken by position in ${byPlace} ${byPlace === 1 ? "stack" : "stacks"}` : `chosen by ${names.length === 1 ? "its name" : "their names"}`;
    return { ...s, value: `${names.join(", ")} (${how})` };
  });
}

/** The settings of a record as dotted paths ("seg.sigma"); a map with a dot in one of its keys ("Dose 0.5") stays one value, so a key is never split inside a name (r38 real-data R1). */
export function flatten(obj: Obj, prefix = ""): [string, Json][] {
  return Object.entries(obj).flatMap(([k, v]) =>
    isObj(v) && !Object.keys(v).some((name) => name.includes(".")) ? flatten(v, `${prefix}${k}.`) : ([[`${prefix}${k}`, v]] as [string, Json][]),
  );
}

/** A figure's n per group (`n_per_group`: per measure, each group's count in the order drawn), one setting for each measure. */
function sizeSettings(v: unknown): Setting[] {
  if (!isObj(v)) return [];
  return Object.entries(v).flatMap(([metric, groups]) => {
    const drawn = Object.entries(isObj(groups) ? groups : {}).filter(([, k]) => typeof k === "number");
    return drawn.length ? [{ key: `n_per_group:${metric}`, label: `Samples per group: ${metricInfo(metric).label}`, value: drawn.map(([g, k]) => `${namedCondition(g)} (n = ${k})`).join(", ") }] : [];
  });
}

/** Whether the run recorded every condition as read from the file names, as `--condition-from filename` does. */
export const byFileName = (conditions: readonly Condition[]) => conditions.length > 0 && conditions.every((c) => c.namedBy === "filename");

function conditionsOf(resolved: Obj | null): Condition[] {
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

const INPUT_LABELS: Record<string, string> = { stacks: "Stacks", backgrounds: "Blanks", files: "Files" };

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((p): p is string => typeof p === "string") : []);

/** What the run's files were taken as: those left out as blanks (--leave-out), and those named like blanks yet measured as samples
    (only a name that says no dye: a "control" is a sample, never called blank-named); and the stacks of a depth run deeper
    than, or of another size than, their blank; and the dataset's folder the blanks are named within. */
const blankChoices = (config: Obj, filesRead: Obj, resolved: Obj | null) => ({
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

/** An analysis or command as the catalogs serve it: what a record is labelled from. */
type Catalogued = { id: string; title: string; params: readonly Param[]; uses_blank?: boolean };

/** The settings a record of `tool` is labelled by: its own catalog entry's, then any other entry's of the same name. */
export function recordParams(tool: string | null, catalog: readonly Catalogued[] = []): ParamsByName {
  const byName = new Map<string, Param>();
  for (const p of catalog.flatMap((a) => a.params)) if (!byName.has(p.name)) byName.set(p.name, p);
  for (const p of catalog.find((a) => a.id === tool)?.params ?? []) byName.set(p.name, p);
  return byName;
}

/** The figure kinds that have a name of their own, in the words the board and Methods use (r35 real-data N2). */
export const FIGURE_KIND_NAMES: Record<string, string> = { strip: "dot plot", box: "box plot" };

/** A table command run that tested a trend alone (its analyses: trend). */
const trendOnly = (config: Obj) => config.tool === "stats" && Array.isArray(config.analyses) && config.analyses.length === 1 && config.analyses[0] === "trend";
/** A table command's settings and the one test that reads each (`cli_stats`): a second factor, strata, the bootstrap's
    resamples and seed. */
const READ_BY: Record<string, string> = { factor: "srh", strata: "stratified", n_boot: "bootstrap", seed: "bootstrap" };
/** A table command setting that none of its run's tests read (`READ_BY`): never shown, as though it changed a result (r14 walk-4). */
const unreadStat = (source: Obj, key: string) => source.tool === "stats" && Array.isArray(source.analyses) && !!READ_BY[key] && !source.analyses.includes(READ_BY[key]);

/** A branch length with pruning off (`prune` false) is unused: never shown as though it pruned; nor a setting none of a run's tests read,
    nor a splitting option the run's seeds did not use (`unreadSeed`). */
const unusedIn = (source: Obj, key: string) =>
  (key.split(".").pop() === "min_branch_length" && flatten(source).some(([k, v]) => k.split(".").pop() === "prune" && v === false)) || unreadStat(source, key) || unreadSeed(source, key) || splitOff(source, key) || sizeReplaced(source, key);

/** The size limit in voxels (pixels) of a run whose limit in µm³ (µm²) replaced it: only the one applied is listed (r40 L-a). */
const sizeReplaced = (source: Obj, key: string) => key === "min_size" && ((asFinite(source.min_size_um3) ?? 0) > 0 || (asFinite(source.min_size_um2) ?? 0) > 0);

/** "Split from" of a run that split nothing (no split distance, seeds by shape): it describes no step (r40 NL-D). */
const splitOff = (source: Obj, key: string) => key === "split_seeds" && (str(source.split_seeds) ?? "distance") === "distance" && !((asFinite(source.split_min_distance_um) ?? 0) > 0);

/** Each test a table command runs (`cli_stats --analysis`) in words; pairs of three or more groups are tested across all of them too. */
const TEST_WORDS: Record<string, (groups: number) => string> = {
  pairs: (n) => `every pair of groups (Mann–Whitney U)${n >= omnibusMinGroups() ? ", and across all groups (Kruskal–Wallis)" : ""}`,
  omnibus: () => "across all groups at once (Kruskal–Wallis)",
  welch: () => "every pair of groups (Welch t-test)",
  stratified: () => "every pair within each stratum, pooled across strata (Stouffer)",
  srh: () => "two factors on ranks (Scheirer–Ray–Hare)",
  bootstrap: () => "fold changes and means with bootstrap intervals",
  trend: () => "a trend along the order of the groups",
};

/** A table command's tests in words ("Every pair of groups (Mann–Whitney U), and across all groups (Kruskal–Wallis)"), never its option names. */
function testsWords(config: Obj, analyses: readonly Json[]): string {
  const groups = Array.isArray(config.groups) ? config.groups.length : 0;
  const words = analyses.map((a) => TEST_WORDS[String(a)]?.(groups) ?? String(a)).join("; ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

/** Settings that act only across a stack's slices (speck removal on the 3D masks, the 2D shortcuts compared with 3D): on
    single planes they did nothing, so a run of single planes only does not list them (r14 walk-3 R14-4). */
const ACROSS_SLICES = new Set(["opening", "shortcuts_2d"]);
/** A label in a run of single planes, whose files are images, never stacks: "Stacks at once" → "Images at once". */
/** Whether every file of a run was a single plane (`n_slices`, recorded by a run that reads stacks): its files are images. */
export const planar = (config: Record<string, unknown>) => pairOf(config.n_slices, "min", "max")?.max === 1;
const asImages = (label: string) => label.replace(/\bStack/g, "Image").replace(/\bstack/g, "image");

/** A recorded key that is a fact of the run, not a setting, in words: the figures it saved (a list beside its "Save figures"
    switch), the experiment's conditions file (a path in the app's own folder); null for any other key. */
function recordedFact(key: string, v: Json): Setting | null {
  if (key === "figures" && Array.isArray(v)) return { key, label: "Figures saved", value: `${v.length} ${v.length === 1 ? "file" : "files"}` };
  if (key === "conditions" && typeof v === "string") return { key, label: "Conditions", value: "As set in the experiment (below)" };
  return null;
}

/** A repeat's record (`sweeps.py`: its setting, value and parent) in words, as its form names the setting; null for none. */
function sweepOf(v: unknown, describe: (key: string, v: Json) => Setting): RecordView["sweep"] {
  if (!isObj(v) || typeof v.setting !== "string") return null;
  const said = describe(v.setting, (v.value ?? null) as Json);
  return { at: `${said.label} ${said.value}`, parent: str(v.parent) };
}

/** A table command's measures by their names, one from the next by ";" (a name may hold a comma), and a trend's test in words; null else. */
function commandFact(config: Obj, key: string, v: Json): Setting | null {
  const kind = config.tool === "figure" && key === "kind" && typeof v === "string" ? FIGURE_KIND_NAMES[v] : undefined;
  if (kind) return { key, label: "Kind", value: kind.charAt(0).toUpperCase() + kind.slice(1) };
  if (config.tool !== "stats") return null;
  if (key === "metrics" && Array.isArray(v)) return { key, label: "Measures", value: v.map((m) => metricInfo(String(m)).label).join("; ") };
  if (key === "analyses" && Array.isArray(v)) return { key, label: "Tests", value: testsWords(config, v) };
  // the group column in the dialog's and Methods' words ("Condition"), never its file name "group" (r13 paper L1)
  if (key === "group" && typeof v === "string") return { key, label: "Groups come from", value: columnLabel(v, null, false) };
  return null;
}

/** The record of a run, ready to show: `catalog` is the analyses and commands it is labelled from. */
export function readRecord(
  config: Record<string, unknown> | null | undefined,
  catalog?: readonly Catalogued[],
): RecordView | null {
  if (!isObj(config)) return null;
  const tool = str(config.tool);
  const resolved = isObj(config.resolved) ? config.resolved : null;
  const env = isObj(config._environment) ? config._environment : {};
  const packages = isObj(env.packages) ? env.packages : {};
  const readers = isObj(env.optional_readers) ? env.optional_readers : {};
  const filesRead = isObj(config.files_read) ? config.files_read : {};
  const params = recordParams(tool, catalog);
  const names = resolved?.channel_names ?? config.channel_names;
  const channelNames = Array.isArray(names) ? names.map((n) => (typeof n === "string" ? n : "")) : [];
  const describe = (key: string, v: Json) => describeSetting(key, v, params, channelNames);
  // a driver's copy of a setting the catalog shows is said once, by the catalog's name
  const twin = (key: string) => !!TWIN_OF[key] && params.has(TWIN_OF[key]!);
  const source: Obj = resolved ?? config;
  const settings = flatten(source)
    .filter(([k]) => !NOT_SETTINGS.has(k.split(".")[0]!) && !k.startsWith("_") && !twin(k) && !unusedIn(source, k) && !(planar(config) && ACROSS_SLICES.has(k.split(".").pop()!)))
    .map(([key, v]) => recordedFact(key, v) ?? commandFact(config, key, v) ?? describe(key, v)).concat(sizeSettings(config.n_per_group));
  if (resolved) {
    // Extra facts the driver recorded next to the manifest (e.g. which count method ran).
    for (const [key, v] of Object.entries(config)) {
      // a reading choice or the dataset folder the manifest kept is recorded beside it too (`io.reading_record`): said once
      if (NOT_SETTINGS.has(key) || key.startsWith("_") || isObj(v) || twin(key) || unusedIn(config, key) || (BESIDE_MANIFEST.has(key) && key in resolved)) continue;
      settings.push(recordedFact(key, v) ?? describe(key, v));
    }
  }

  const inputs: RecordView["inputs"] = Object.entries(filesRead)
    .filter(([k, v]) => k !== "output_dir" && Array.isArray(v))
    .map(([k, v]) => ({
      label: (planar(config) ? asImages : String)(INPUT_LABELS[k] ?? settingLabel(k, params)),
      paths: [...new Set(strings(v))], measured: strings(v).length,
    }))
    .filter((i) => i.paths.length > 0);
  if (str(config.input_dir)) inputs.unshift({ label: "Input folder", paths: [str(config.input_dir)!] });
  const conditions = conditionsOf(resolved);
  const blankFiles = Array.isArray(filesRead.backgrounds) ? filesRead.backgrounds.length : 0;

  return {
    tool,
    // an older record that names no analysis says so, never a placeholder name
    toolLabel: trendOnly(config) ? TOOLS.trend.name : tool ? kindLabel(tool, catalog) : "Not recorded",
    // finished: "incomplete" with the stacks it left out named is a run that finished without them
    complete: config.status === undefined || config.status === "complete" || namesMissed(config),
    version: str(packages.fluorostats),
    commit: str(env.fluorostats_commit),
    python: str(env.python), gpu: gpuOf(config),
    manifest: str(config.manifest),
    title: str(resolved?.title),
    // a folder run on the experiment's conditions (--conditions) took them from its sheet: "Condition comes from" did not apply
    settings: settings.filter((s) => s.key !== "input_dir" && !(s.key === "condition_from" && str(config.conditions) && !byFileName(conditions))).map((s) => ({ ...s, ...(s.key === "condition_from" && byFileName(conditions) && { value: "File name" }), ...(planar(config) && { label: asImages(s.label) }), ...(s.key === "workers" && config.workers_auto === true && { value: `Automatic (${s.value})` }), ...(s.key === "device" && { value: deviceWords(config) }), ...(s.key === "count_objects" && s.value === "Off" && countsObjects(config) && { value: "On (counted by another setting)" }) })),
    conditions,
    inputs,
    sweep: sweepOf(resolved?.sweep ?? config.sweep, describe),
    outputDir: str(filesRead.output_dir) ?? str(resolved?.output_dir) ?? str(config.output_dir) ?? str(config.output_path),
    packages: Object.entries(packages).map(([k, v]) => [k, v === null || v === undefined ? "not recorded" : String(v)] as [string, string]),
    readers: Object.entries(readers).map(([k, v]) => [k, v === true] as [string, boolean]),
    channelNames,
    blanked: blankFiles > 0 || conditions.some((c) => c.background.length > 0), blankFiles,
    unblanked: conditions.some((c) => c.background.length > 0) ? conditions.filter((c) => c.background.length === 0).map((c) => c.name) : [],
    ...blankChoices(config, filesRead, resolved),
  };
}
