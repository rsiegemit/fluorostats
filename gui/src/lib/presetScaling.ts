// A preset chosen at one nucleus size carried to another (`presets.scaled`): each size-dependent setting times
// diameter / the preset's diameter to its power (`AnalysisPreset.scales`: 1 a length, 2 an area, 3 a volume).

import type { AnalysisPreset } from "@/api/presets";

/** The preset's settings at nuclei of `diameter` (µm, or px on uncalibrated files); its own settings when it was chosen at
    no nucleus size or `diameter` is none. One factor of the ratio at a time, as Python multiplies, so both agree to the bit. */
export function scaledSettings(preset: AnalysisPreset, diameter: unknown): Record<string, unknown> {
  const at = preset.diameter_um;
  if (!at || typeof diameter !== "number" || !(diameter > 0) || !Number.isFinite(diameter)) return preset.settings;
  const ratio = diameter / at;
  const scale = (v: unknown, power: number) => {
    let f = 1;
    for (let i = 0; i < power; i++) f *= ratio;
    return (v as number) * f;
  };
  return Object.fromEntries(Object.entries(preset.settings).map(([k, v]) => [k, k in (preset.scales ?? {}) ? scale(v, preset.scales![k]!) : v]));
}

/** The settings of the preset its nucleus diameter scales, by name. */
export const scaledNames = (preset: AnalysisPreset): string[] => Object.keys(preset.settings).filter((k) => k in (preset.scales ?? {}));
