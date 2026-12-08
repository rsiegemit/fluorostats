// run_config.json in plain words: what ran, with which settings, on which files,
// in which environment, plus a methods paragraph generated from it.

import type { Analysis, Param } from "@/api/types";
import { kindLabel } from "@/features/jobs/jobModel";
import { windowLabel } from "./summaryModel";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const numOr = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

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
}

export interface RecordView {
  tool: string | null;
  toolLabel: string;
  complete: boolean;
  version: string | null;
  commit: string | null;
  python: string | null;
  manifest: string | null;
  title: string | null;
  settings: Setting[];
  conditions: Condition[];
  inputs: { label: string; paths: string[] }[];
  outputDir: string | null;
  packages: [string, string][];
  readers: [string, boolean][];
}

const LABELS: Record<string, string> = {
  signal_label: "Signal name",
  channel: "Channel",
  reducer: "Per-slice statistic",
  n_surface: "Slices averaged at the surface",
  surface: "Surface",
  fit_offset: "Decay fit",
  fit_r2_threshold: "Minimum fit R²",
  parametric: "Welch t-tests",
  auc_windows_um: "AUC windows",
  downsample_xy: "Lateral pooling",
  large_diameter_um: "Large-domain diameter",
  figures: "Figures",
  live_channel: "Live channel",
  dead_channel: "Dead channel",
  count_method: "Counting method",
  condition_from: "Condition from",
  threshold: "Threshold method",
  threshold_scale: "Threshold scale",
  min_size: "Minimum object size",
  sigma: "Smoothing σ",
  bg_radius: "Background radius",
  opening: "Noise opening",
  no_overlays: "Skip overlays",
  no_plots: "Skip plots",
  no_skeleton: "Skip skeleton",
  prune: "Prune spurs",
  pruning: "Pruning",
  min_branch_length: "Minimum branch length",
  ch_override: "Channel override",
  enrich: "Brighter than surroundings by",
  n_sigma: "Noise margin",
  min_signal_fraction: "Analyse down to",
  min_diameter_um: "Smallest structure",
  background_sigma_um: "Surroundings scale",
  split_min_distance_um: "Split touching structures",
  smooth_sigma_um: "Smoothing σ",
  method: "Threshold method",
  count_seg_method: "Counting threshold method",
  input_dir: "Input folder",
};

// The Methods paragraph names settings as a paper would; the interface uses plainer labels.
const METHODS_TERMS: Record<string, string> = {
  enrich: "enrichment threshold",
  n_sigma: "noise threshold (σ)",
  min_signal_fraction: "minimum signal fraction",
  min_diameter_um: "minimum domain diameter",
  background_sigma_um: "local-matrix scale",
  split_min_distance_um: "split distance",
};

const UNITS: Record<string, string> = {
  large_diameter_um: "µm",
  min_diameter_um: "µm",
  background_sigma_um: "µm",
  split_min_distance_um: "µm",
  smooth_sigma_um: "µm",
  min_branch_length: "µm",
  sigma: "px",
  bg_radius: "px",
};

/** Keys that are not settings: identity, inputs, outputs, bookkeeping. */
const NOT_SETTINGS = new Set([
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
]);

export function settingLabel(key: string): string {
  const leaf = key.split(".").pop() ?? key;
  const known = LABELS[leaf];
  const text = known ?? leaf.replace(/_um$/, "").replace(/_/g, " ");
  const label = text.charAt(0).toUpperCase() + text.slice(1);
  const parent = key.includes(".") ? key.split(".")[0] : null;
  return parent && parent !== "params" && parent !== "seg" ? `${label} (${parent})` : label;
}

/** Switches the drivers record that read better as a phrase than as Yes/No: [on, off]. */
const SWITCH_PHRASES: Record<string, [string, string]> = {
  figures: ["Drawn for every stack", "Not drawn"],
  fit_offset: ["With an additive offset", "Without an offset"],
  parametric: ["Also run", "Not run"],
};

/** A setting value in words: windows as ranges, switches as phrases, lists joined. */
export function settingValue(key: string, v: Json): string {
  const leaf = key.split(".").pop() ?? key;
  const unit = UNITS[leaf] ?? (leaf.endsWith("_um") ? "µm" : "");
  const withUnit = (s: string) => (unit ? `${s} ${unit}` : s);
  if (v === null) return "Automatic";
  if (typeof v === "boolean") {
    const phrase = SWITCH_PHRASES[leaf];
    return phrase ? phrase[v ? 0 : 1] : v ? "Yes" : "No";
  }
  if (typeof v === "number") return leaf === "downsample_xy" ? `${v}×` : withUnit(String(v));
  if (typeof v === "string") return v;
  if (leaf === "auc_windows_um" && Array.isArray(v)) {
    return v.map((w) => (Array.isArray(w) && w.length === 2 ? `${w[0]}–${w[1]} µm` : w === "full" ? "full depth" : JSON.stringify(w))).join(", ");
  }
  if (Array.isArray(v) && v.every((x) => typeof x === "number" || typeof x === "string")) return withUnit(v.join(", "));
  return JSON.stringify(v);
}

/** The analysis form's settings by name (to label a record as the form did). */
export type ParamsByName = ReadonlyMap<string, Param>;

const channelText = (v: Json, names: readonly string[]): string => {
  if (typeof v !== "number") return v === null ? "Chosen automatically" : settingValue("channel", v);
  const name = names[v];
  return name ? `${name} (channel ${v})` : `Channel ${v}`;
};

/** One recorded setting, labelled as the analysis form labels it (catalog `Param`), else humanised. */
export function describeSetting(key: string, v: Json, params?: ParamsByName, channelNames: readonly string[] = []): Setting {
  const leaf = key.split(".").pop() ?? key;
  const param = params?.get(leaf);
  if (!param) {
    const value = /(^|_)channel$/.test(leaf) ? channelText(v, channelNames) : settingValue(key, v);
    return { key, label: settingLabel(key), value };
  }
  let value: string;
  if (param.kind === "channel") value = channelText(v, channelNames);
  else if (param.kind === "boolean" && typeof v === "boolean") value = (param.invert ? !v : v) ? "Yes" : "No";
  else if (param.kind === "choice" && typeof v === "string") value = param.choice_labels?.[v] ?? v.charAt(0).toUpperCase() + v.slice(1);
  else if (typeof v === "number" && param.unit) value = param.unit === "×" ? `${v}×` : `${v} ${param.unit}`;
  else value = settingValue(key, v);
  return { key, label: param.label, value };
}

function flatten(obj: Obj, prefix = ""): [string, Json][] {
  return Object.entries(obj).flatMap(([k, v]) =>
    isObj(v) ? flatten(v, `${prefix}${k}.`) : ([[`${prefix}${k}`, v]] as [string, Json][]),
  );
}

function conditionsOf(resolved: Obj | null): Condition[] {
  const groups = resolved?.groups;
  if (!Array.isArray(groups)) return [];
  return groups.filter(isObj).map((g) => {
    const stacks = Array.isArray(g.stacks) ? g.stacks.filter(isObj) : [];
    const aux = stacks.filter((s) => s.role === "aux").length;
    const bg = g.background;
    return {
      name: str(g.name) ?? "",
      primary: stacks.length - aux,
      aux,
      background: typeof bg === "string" ? [bg] : Array.isArray(bg) ? bg.filter((b): b is string => typeof b === "string") : [],
    };
  });
}

const INPUT_LABELS: Record<string, string> = { stacks: "Stacks", backgrounds: "Blanks", files: "Files" };

/** The record of a run, ready to show. */
export function readRecord(
  config: Record<string, unknown> | null | undefined,
  catalog?: readonly Analysis[],
): RecordView | null {
  if (!isObj(config)) return null;
  const tool = str(config.tool);
  const resolved = isObj(config.resolved) ? config.resolved : null;
  const env = isObj(config._environment) ? config._environment : {};
  const packages = isObj(env.packages) ? env.packages : {};
  const readers = isObj(env.optional_readers) ? env.optional_readers : {};
  const filesRead = isObj(config.files_read) ? config.files_read : {};
  const params: ParamsByName = new Map((catalog?.find((a) => a.id === tool)?.params ?? []).map((p) => [p.name, p]));
  const names = resolved?.channel_names ?? config.channel_names;
  const channelNames = Array.isArray(names) ? names.map((n) => (typeof n === "string" ? n : "")) : [];
  const describe = (key: string, v: Json) => describeSetting(key, v, params, channelNames);

  const source: Obj = resolved ?? config;
  const settings = flatten(source)
    .filter(([k]) => !NOT_SETTINGS.has(k.split(".")[0]!) && !k.startsWith("_"))
    .map(([key, v]) => describe(key, v));
  if (resolved) {
    // Extra facts the driver recorded next to the manifest (e.g. which count method ran).
    for (const [key, v] of Object.entries(config)) {
      if (NOT_SETTINGS.has(key) || key.startsWith("_") || isObj(v)) continue;
      settings.push(describe(key, v));
    }
  }

  const inputs = Object.entries(filesRead)
    .filter(([k, v]) => k !== "output_dir" && Array.isArray(v))
    .map(([k, v]) => ({
      label: INPUT_LABELS[k] ?? settingLabel(k),
      paths: [...new Set((v as Json[]).filter((p): p is string => typeof p === "string"))],
    }))
    .filter((i) => i.paths.length > 0);
  if (!resolved && str(config.input_dir)) inputs.unshift({ label: "Input folder", paths: [str(config.input_dir)!] });

  return {
    tool,
    toolLabel: kindLabel(tool, catalog),
    complete: config.status === undefined || config.status === "complete",
    version: str(packages.fluorostats),
    commit: str(env.fluorostats_commit),
    python: str(env.python),
    manifest: str(config.manifest),
    title: str(resolved?.title),
    settings: settings.filter((s) => s.key !== "input_dir"),
    conditions: conditionsOf(resolved),
    inputs,
    outputDir: str(filesRead.output_dir) ?? str(resolved?.output_dir) ?? str(config.output_dir) ?? str(config.output_path),
    packages: Object.entries(packages).map(([k, v]) => [k, String(v)] as [string, string]),
    readers: Object.entries(readers).map(([k, v]) => [k, v === true] as [string, boolean]),
  };
}

// --- methods paragraph -----------------------------------------------------------

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
/** A count that starts a sentence ("Two", "12"). */
const countWord = (n: number) => WORDS[n] ?? String(n);

const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

function conditionsSentence(conditions: Condition[]): string {
  if (conditions.length === 0) return "";
  const parts = conditions.map((c) => `${c.name} (n = ${c.primary})`);
  const aux = conditions.reduce((a, c) => a + c.aux, 0);
  let text = `Conditions: ${list(parts)}.`;
  if (aux > 0) {
    text += ` ${countWord(aux)} additional ${aux === 1 ? "field was" : "fields were"} analysed but excluded from the condition means and tests.`;
  }
  return text;
}

function statsSentence(conditions: Condition[], measures: string, correction: string): string {
  const base = "Values are reported per stack and as the mean ± SEM of each condition.";
  if (conditions.length !== 2) return base;
  return `${base} The two conditions were compared with two-sided Mann–Whitney U tests on ${measures} (Benjamini–Hochberg false-discovery-rate correction ${correction}); effect sizes are given as Cliff's δ.`;
}

const versionPhrase = (r: RecordView) =>
  `fluorostats${r.version ? ` ${r.version}` : ""}${r.python ? ` (Python ${r.python})` : ""}`;

function changedSettings(params: unknown): string {
  if (!isObj(params) || Object.keys(params).length === 0) return "";
  return list(
    flatten(params).map(([k, v]) => `${METHODS_TERMS[k] ?? settingLabel(k).toLowerCase()} ${settingValue(k, v)}`),
  );
}

function depthSentences(r: RecordView, m: Obj): string[] {
  const ch = numOr(m.channel);
  const signal = str(m.signal_label);
  const windows = Array.isArray(m.auc_windows_um)
    ? m.auc_windows_um.map((w) => (Array.isArray(w) && w.length === 2 ? windowLabel(`${w[0]}_${w[1]}um`) : windowLabel(String(w))))
    : [];
  const detect = m.surface === "detect";
  const nSurf = numOr(m.n_surface);
  const r2 = numOr(m.fit_r2_threshold);
  return [
    `Probe penetration was quantified with ${versionPhrase(r)} using its depth-penetration analysis.`,
    `For each z-stack${signal ? ` (${signal}` : ""}${ch !== null ? `${signal ? ", " : " ("}channel ${ch}` : ""}${signal || ch !== null ? ")" : ""}, the ${str(m.reducer) ?? "mean"} intensity of every slice was computed${detect ? ", with depth measured below the sample surface detected locally across the field" : ", taking the first slice as the sample surface"}, and the condition's blank (no-fluorophore) stack was subtracted as background.`,
    `Profiles were normalised to the mean of the first ${nSurf ?? "few"} slices at the surface${windows.length ? `, and the area under the normalised profile (AUC) was integrated over ${list(windows)}` : ""}.`,
    `A single-exponential decay${m.fit_offset === true ? " with an additive offset" : ""} was fitted to each background-subtracted profile to give the penetration constant λ${r2 !== null ? `; fits with R² below ${r2} were not accepted` : ""}.`,
    conditionsSentence(r.conditions),
    statsSentence(r.conditions, "the normalised AUC of each window and on λ", "across windows"),
  ];
}

function domainsSentences(r: RecordView, m: Obj): string[] {
  const ch = numOr(m.channel);
  const detect = m.surface !== "first_slice";
  const pool = numOr(m.downsample_xy);
  const changed = changedSettings(m.params);
  return [
    `Tracer-enriched domains were segmented with ${versionPhrase(r)} using its domain analysis.`,
    `Each z-stack${ch !== null ? ` (channel ${ch})` : ""} had the mean intensity of its condition's blank stack subtracted${detect ? ", its surface detected per column so that depth is measured below the local surface" : ", with the first slice taken as the surface"}${pool !== null ? `, and was pooled ${pool}× laterally before segmentation` : ""}.`,
    changed ? `Segmentation settings changed from the library defaults: ${changed}.` : "Segmentation used the library's default settings.",
    "Per stack, the number and density of domains per usable volume, the volume fraction in domains, domain size and shape, and tracer enrichment inside domains relative to the surrounding gel were measured.",
    conditionsSentence(r.conditions),
    statsSentence(r.conditions, "volume fraction, domain density and median enrichment", "across these measures"),
  ];
}

function viabilitySentences(r: RecordView, m: Obj): string[] {
  const seg = isObj(m.seg) ? m.seg : {};
  const live = numOr(m.live_channel);
  const dead = numOr(m.dead_channel);
  const method = str(seg.method);
  const minSize = numOr(seg.min_size);
  const count = str(m.count_method);
  return [
    `Live/Dead viability was quantified with ${versionPhrase(r)} using its viability analysis${live !== null && dead !== null ? ` (live channel ${live}, dead channel ${dead})` : ""}.`,
    `Each channel was maximum-projected over depth and segmented${method ? ` with ${method} thresholding` : ""}${minSize !== null ? `, removing objects below ${minSize} pixels` : ""}, giving live and dead coverage and area-based viability; cells were counted on the projections${count ? ` (counting method: ${count})` : ""} and expressed per mm² using each stack's pixel calibration.`,
    conditionsSentence(r.conditions),
    statsSentence(r.conditions, "live coverage, live cell density and area-based viability", "across these measures"),
  ];
}

function quantSentences(r: RecordView, m: Obj): string[] {
  const is3d = r.tool === "quant3d";
  const files = r.inputs.find((i) => i.label === "Files")?.paths.length ?? null;
  const sigma = numOr(m.sigma);
  const bg = numOr(m.bg_radius);
  const thr = str(m.threshold);
  const scale = numOr(m.threshold_scale);
  const minSize = numOr(m.min_size);
  const skeleton = is3d && m.no_skeleton !== true;
  return [
    `${is3d ? "Three-dimensional" : "Two-dimensional"} structure was quantified with ${versionPhrase(r)}${files !== null ? ` on ${files} ${is3d ? "z-stacks" : "images"}` : ""}, grouped into conditions by ${m.condition_from === "parent" ? "their parent folder" : `${str(m.condition_from) ?? "folder"}`}.`,
    `${is3d ? "Stacks" : "Images"} were smoothed${sigma !== null ? ` (Gaussian σ = ${sigma} px${is3d ? " in-plane" : ""})` : ""}${bg ? `, background-subtracted (radius ${bg} px)` : ""} and segmented${thr ? ` with ${thr} thresholding` : ""}${scale !== null ? ` scaled by ${scale}` : ""}${minSize !== null ? `; objects smaller than ${minSize} ${is3d ? "voxels" : "pixels"} were removed` : ""}.`,
    is3d
      ? `Volume fraction, connectivity${skeleton ? ", skeleton length and branching" : ""} and coverage uniformity were measured per stack.`
      : "Area fraction, cluster size and coverage uniformity were measured per image.",
    "Values are reported per file and summarised per condition.",
  ];
}

/** The sentences specific to the analysis that ran. */
function toolSentences(r: RecordView, m: Obj): string[] {
  switch (r.tool) {
    case "depth":
      return depthSentences(r, m);
    case "domains":
      return domainsSentences(r, m);
    case "viability":
      return viabilitySentences(r, m);
    case "quant3d":
    case "quant2d":
      return quantSentences(r, m);
    default:
      return [`Images were analysed with ${versionPhrase(r)} (${r.toolLabel}).`];
  }
}

/** A methods-section paragraph built only from what the record states. */
export function methodsParagraph(config: Record<string, unknown> | null | undefined): string {
  const r = readRecord(config);
  if (!r || !isObj(config)) return "";
  const m: Obj = isObj(config.resolved) ? config.resolved : config;
  const sentences = toolSentences(r, m);
  if (r.commit) sentences.push(`Library source revision ${r.commit}.`);
  return sentences.filter(Boolean).join(" ");
}
