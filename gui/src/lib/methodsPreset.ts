// The preset a folder run was given (`--preset`), in Methods' words: its name, the values it set, where they were
// chosen, and any of them the run changed. Nothing for a run without one.

import type { Analysis } from "@/api/types";
import "@/api/presets";
import { listed } from "./format";
import { str, type Json, type Obj } from "./jsonValues";
import { describeSetting } from "./record";

/** A setting's label as a phrase of a sentence: the menu's qualifier of a size limit, "(volume)" or "(area)", is the unit's to say. */
const phrase = (label: string) => label.replace(/\s*\((volume|area)\)$/, "").toLowerCase();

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
    return shown.value === "Off" ? "" : `${phrase(shown.label)} ${shown.value}`;
  };
  // the steps it switches off say nothing, as Methods says nothing of a step that is off
  const set = Object.entries(preset.settings).map(([key, v]) => words(key, v)).filter(Boolean);
  // "changed split touching objects to 2 µm", "… to off" (r40 L3)
  const changed = Object.entries(preset.settings)
    .filter(([key, v]) => key in m && JSON.stringify(m[key]) !== JSON.stringify(v))
    .map(([key]) => {
      const shown = describeSetting(key, m[key] as Json, params, [], true);
      return `${phrase(shown.label)} to ${shown.value === "Off" ? "off" : shown.value}`;
    });
  const after = changed.length ? ` The run then changed ${listed(changed)}.` : "";
  const derived = preset.derived ? ` For this analysis, ${preset.derived}.` : "";
  return `Settings were the ${preset.label} preset (${listed(set)}), ${preset.evidence}.${derived}${after}`;
}
