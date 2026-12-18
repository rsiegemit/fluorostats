// A recorded setting in words, labelled as the analysis form labels it (catalog `Param`), else humanised.

import type { Param } from "@/api/types";
import { PLANES_WORDS } from "@/api/planes";
import { upperFirst, withoutAside } from "./format";
import { isPlaceholderChannel } from "./channelName";
import { metricInfo, shownUnits } from "./metrics";
import { pyG, windowLabelOf, windowTitle } from "./windows";
import { isObj, type Json, type Obj } from "./jsonValues";
import { OFF, ZERO_IS_OFF } from "./offAtZero";
import type { ChannelFlag, Setting } from "./recordView";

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
export const TWIN_OF: Record<string, string> = { pruning: "prune", ch_override: "channel" };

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

/** A recorded key in words: the catalog's label when a catalog setting names it (`params`), else `RECORD_LABELS`, else humanised. */
export function settingLabel(key: string, params?: ParamsByName): string {
  const leaf = key.split(".").pop() ?? key;
  // the radius in pixels is the row the form calls by the µm one's name (`UNIT_PAIRS`: one size, two units)
  const known = (leaf === "bg_radius" && params?.get("bg_radius_um")?.label) || params?.get(leaf)?.label || RECORD_LABELS[leaf];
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

/** The sizes the user gives for files without one: in µm whatever the run measured in (never "0.5 slices").
    A volume limit too: the voxels it came to on files with no size are its `um_in_pixels` note's, at the z-step a stack
    recorded (50 µm³ came to 25 voxels at 2 µm per slice), never "50 voxels". */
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
  if (v === 0 && ZERO_IS_OFF.has(leaf)) return OFF;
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
export type ParamsByName = ReadonlyMap<string, Param>;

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
  else if (v === 0 && ZERO_IS_OFF.has(leaf)) value = OFF;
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

/** An analysis or command as the catalogs serve it: what a record is labelled from. */
export type Catalogued = { id: string; title: string; params: readonly Param[]; uses_blank?: boolean };

/** The settings a record of `tool` is labelled by: its own catalog entry's, then any other entry's of the same name. */
export function recordParams(tool: string | null, catalog: readonly Catalogued[] = []): ParamsByName {
  const byName = new Map<string, Param>();
  for (const p of catalog.flatMap((a) => a.params)) if (!byName.has(p.name)) byName.set(p.name, p);
  for (const p of catalog.find((a) => a.id === tool)?.params ?? []) byName.set(p.name, p);
  return byName;
}
