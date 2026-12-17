// The preset a folder run was given (`--preset`), in Methods' words: its name, the values it set, where they were
// chosen, the nucleus diameter it was scaled to, and any of them the run changed. Nothing for a run without one.

import type { Analysis } from "@/api/types";
import "@/api/presets";
import { listed, sig3 } from "./format";
import { isObj, str, type Json, type Obj } from "./jsonValues";
import { describeSetting } from "./record";
import { pyG } from "./windows";

/** "Settings were the Dense nuclei (spheroids) preset (…), chosen on …", or "". In µm as the preset gives and derives its
    values, whatever the run measured in: what a run of uncalibrated files applied is its `um_in_pixels` note's (r40 NL-C). */
export function presetSentence(m: Obj, analysis: Analysis | undefined): string {
  const name = str(m.preset);
  if (!name || name === "none") return "";
  const preset = analysis?.presets?.[name];
  if (!preset) return `Settings were those of the ${name} preset.`;
  const params = new Map((analysis?.params ?? []).map((p) => [p.name, p]));
  const words = (key: string, v: unknown) => {
    // splitting by shape is the distance-transform watershed Methods describes: "split from Shape" says nothing more (r40 L-c)
    if (key === "split_seeds" && v === "distance") return "";
    const shown = describeSetting(key, v as Json, params, [], true);
    return shown.value === "Off" ? "" : `${shown.label.toLowerCase()} ${shown.value}`;
  };
  // the steps it switches off say nothing, as Methods says nothing of a step that is off
  const set = Object.entries(preset.settings).map(([key, v]) => words(key, v)).filter(Boolean);
  const scaled = scaledSentence(m.nucleus_diameter, words);
  // what the run applied: the preset's values, its size-dependent ones as scaled to the nucleus diameter
  const applied = { ...preset.settings, ...(isObj(m.nucleus_diameter) && isObj(m.nucleus_diameter.settings) ? m.nucleus_diameter.settings : {}) };
  // "changed split touching objects to 2 µm", "… to off" (r40 L3)
  const changed = Object.entries(applied)
    .filter(([key, v]) => key in m && JSON.stringify(m[key]) !== JSON.stringify(v))
    .map(([key]) => {
      const shown = describeSetting(key, m[key] as Json, params, [], true);
      return `${shown.label.toLowerCase()} to ${shown.value === "Off" ? "off" : shown.value}`;
    });
  const after = changed.length ? ` The run then changed ${listed(changed)}.` : "";
  const derived = preset.derived ? ` For this analysis, ${preset.derived}.` : "";
  return `Settings were the ${preset.label} preset (${listed(set)}), ${preset.evidence}.${derived}${scaled}${after}`;
}

/** The nucleus diameter the preset's size-dependent values were scaled to (`run_config.nucleus_diameter`), how it was
    obtained and the values it gave, as a sentence; "" for a run without one. */
function scaledSentence(said: unknown, words: (key: string, v: unknown) => string): string {
  if (!isObj(said) || typeof said.diameter_um !== "number" || !isObj(said.settings)) return "";
  const how = said.source === "estimated" ? "estimated from the images as the median of the files' estimates" : "as given for the run";
  // three figures, as a diameter of nuclei is known to
  const values = Object.entries(said.settings).map(([key, v]) => words(key, typeof v === "number" ? sig3(v) : v)).filter(Boolean);
  const from = typeof said.reference_um === "number" ? ` from the ${pyG(said.reference_um)} µm nuclei it was chosen on` : "";
  return ` Its size-dependent values were scaled to a nucleus diameter of ${sig3(said.diameter_um)} µm (${how})${from}${values.length ? `: ${listed(values)}` : ""}.`;
}
