// run_config.json in plain words: what ran, with which settings, on which files,
// in which environment. The Methods paragraph built from it is `methodsParagraph`.

import { kindLabel } from "./kindLabel";
import { omnibusMinGroups } from "./omnibusMin";
import { metricInfo, namedCondition } from "./metrics";
import { TOOLS } from "./tools";
import { isObj, str, type Json, type Obj } from "./jsonValues";
import { columnLabel } from "./columnLabel";
import { countedWords, countsObjects, deviceWords, GPU_FACTS, gpuOf, sizeLimitUnused, sizeReplaced, splitOff, unreadSeed } from "./recordCompute";
import { defaultSizeLimit } from "./dataNotes";
import { blankChoices, byFileName, conditionsOf, pairOf, strings } from "./recordInputs";
import { describeSetting, flatten, recordParams, settingLabel, TWIN_OF, type Catalogued, type ParamsByName } from "./recordSettings";
import type { Condition, RecordView, Setting } from "./recordView";

/** The record keys naming stacks a finished run did not measure (`report.MISSED_KEYS`). */
const MISSED_KEYS = ["failures", "skipped"] as const;

/** Whether a run's record names stacks it finished without: its status "incomplete" then says so (the failures notice,
    or Methods for those a rerun left out, names them), not that the run stopped with outputs missing. */
export const namesMissed = (config: Record<string, unknown>): boolean => MISSED_KEYS.some((k) => Array.isArray(config[k]) && config[k].length > 0);

export { isObj, str, type Obj } from "./jsonValues";
export { type AutoLeftOut, type AutoLeftOutWhy, type SkippedFile, withoutLeftOut, withoutSkipped } from "./recordLeftOut";
export type * from "./recordView";
export { byFileName } from "./recordInputs";
export { describeSetting, flatten, RECORD_LABELS, recordParams, settingLabel, settingValue, withChosenChannels } from "./recordSettings";

/** What a manifest keeps and the record has again beside it, said once: how the run read its files (`manifest.READING_FIELDS`)
 * the dataset folder it was filled from (`run_record`'s `data_folder`) and the device it computed on (`backend.record`). */
const BESIDE_MANIFEST = new Set(["time_points", "pixel_size_um", "z_step_um", "planes", "data_folder", "device"]);

/** Keys that are not settings: identity, inputs, outputs, bookkeeping. */
const NOT_SETTINGS = new Set([
  // the names the run's figures gave each condition: output, not a setting
  "figure_labels",
  // the projection columns a Live/Dead run wrote: output, not a setting
  "mip_columns",
  // a scoring run's images with no partner: said with its scores (`pairingNote`), never as a setting
  "unmatched",
  // what a repeat changed and of which run: said in words with the run (`RecordView.sweep`)
  "sweep",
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
  // the depth driver's normalised copy of auc_windows_um
  "windows",
  // facts about the stacks, said in Methods
  "channel_flags",
  "channel_guesses",
  "n_slices",
  "stack_depth_um",
  "auc_windows_fitted_to_um",
  "label_images_left_out",
  // files the run left out by itself: shown as a notice and in Methods
  "left_out_auto",
  // which of them a folder run left out: said with the files left out
  "label_images",
  // facts about the files, not settings: shown as notices and in Methods
  "blanks_left_out",
  "blank_shorter_than_stacks",
  "blank_size_differs",
  // what the run noted on its data: said as notes on the data and in Methods, never as a setting
  "notes",
  // the stacks at once the run chose (`--workers auto`): said with their count, "Automatic (8)" (r15 walk-6 L20)
  "workers_auto",
  // the files it could not measure: said as skipped, never as a setting
  "failures",
  // extra fields it could not measure: said in Methods, never as a setting
  "extra_fields_not_measured",
  // the rows the run's contrasts tested, which `fluorostats stats` reads: bookkeeping, not a setting
  "contrast_rows",
  // the run record a stats run took those rows from: said by its where filters
  "rows_from",
  // a figure's n for each group: said by measure and group (`sizeSettings`)
  "n_per_group",
  // the GPU a run computed on, said with its device: "GPU (NVIDIA H100; …)"
  ...GPU_FACTS,
]);

/** A figure's n per group (`n_per_group`: per measure, each group's count in the order drawn), one setting for each measure. */
function sizeSettings(v: unknown): Setting[] {
  if (!isObj(v)) return [];
  return Object.entries(v).flatMap(([metric, groups]) => {
    const drawn = Object.entries(isObj(groups) ? groups : {}).filter(([, k]) => typeof k === "number");
    if (!drawn.length) return [];
    const value = drawn.map(([g, k]) => `${namedCondition(g)} (n = ${k})`).join(", ");
    return [{ key: `n_per_group:${metric}`, label: `Samples per group: ${metricInfo(metric).label}`, value }];
  });
}

const INPUT_LABELS: Record<string, string> = { stacks: "Stacks", backgrounds: "Blanks", files: "Files" };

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
  (key.split(".").pop() === "min_branch_length" && flatten(source).some(([k, v]) => k.split(".").pop() === "prune" && v === false)) ||
  unreadStat(source, key) ||
  unreadSeed(source, key) ||
  splitOff(source, key) ||
  sizeReplaced(source, key) ||
  sizeLimitUnused(source, key);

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
/** Whether every file of a run was a single plane (`n_slices`, recorded by a run that reads stacks): its files are images. */
export const planar = (config: Record<string, unknown>) => pairOf(config.n_slices, "min", "max")?.max === 1;
/** A label in a run of single planes, whose files are images, never stacks: "Stacks at once" → "Images at once". */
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

/** The files a run read, by what each was taken as (stacks, blanks), the input folder first. */
function inputsOf(config: Obj, filesRead: Obj, params: ParamsByName): RecordView["inputs"] {
  const inputs: RecordView["inputs"] = Object.entries(filesRead)
    .filter(([k, v]) => k !== "output_dir" && Array.isArray(v))
    .map(([k, v]) => ({
      label: (planar(config) ? asImages : String)(INPUT_LABELS[k] ?? settingLabel(k, params)),
      paths: [...new Set(strings(v))],
      measured: strings(v).length,
    }))
    .filter((i) => i.paths.length > 0);
  const inputDir = str(config.input_dir);
  return inputDir ? [{ label: "Input folder", paths: [inputDir] }, ...inputs] : inputs;
}

/** A setting row as the record says it, beyond its value in words: a condition read from the file names, in a run of
    single planes an image's label, the workers the run chose, the device it computed on, objects another setting counted,
    and a size limit the run gave in pixels to stacks with no pixel size. `settings`: all the run's rows. */
function recordSettingRow(config: Obj, settings: readonly Setting[], conditions: readonly Condition[], s: Setting): Setting {
  const label = planar(config) ? asImages(s.label) : s.label;
  const sizeLimit = s.key.endsWith("min_diameter_um") ? defaultSizeLimit(config) : null;
  if (s.key === "condition_from" && byFileName(conditions)) return { ...s, label, value: "File name" };
  if (s.key === "workers" && config.workers_auto === true) return { ...s, label, value: `Automatic (${s.value})` };
  if (s.key === "device") return { ...s, label, value: deviceWords(config) };
  if (s.key === "count_objects" && s.value === "Off" && countsObjects(config)) return { ...s, label, value: countedWords(config, settings) };
  if (sizeLimit !== null) return { ...s, label, value: `${sizeLimit} px (the default for stacks with no pixel size)` };
  return { ...s, label };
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

  const inputs = inputsOf(config, filesRead, params);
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
    python: str(env.python),
    gpu: gpuOf(config),
    manifest: str(config.manifest),
    title: str(resolved?.title),
    // a folder run on the experiment's conditions (--conditions) took them from its sheet: "Condition comes from" did not apply
    settings: settings
      .filter((s) => s.key !== "input_dir" && !(s.key === "condition_from" && str(config.conditions) && !byFileName(conditions)))
      .map((s) => recordSettingRow(config, settings, conditions, s)),
    conditions,
    inputs,
    sweep: sweepOf(resolved?.sweep ?? config.sweep, describe),
    outputDir: str(filesRead.output_dir) ?? str(resolved?.output_dir) ?? str(config.output_dir) ?? str(config.output_path),
    packages: Object.entries(packages).map(([k, v]) => [k, v === null || v === undefined ? "not recorded" : String(v)] as [string, string]),
    readers: Object.entries(readers).map(([k, v]) => [k, v === true] as [string, boolean]),
    channelNames,
    blanked: blankFiles > 0 || conditions.some((c) => c.background.length > 0),
    blankFiles,
    unblanked: conditions.some((c) => c.background.length > 0) ? conditions.filter((c) => c.background.length === 0).map((c) => c.name) : [],
    ...blankChoices(config, filesRead, resolved),
  };
}
