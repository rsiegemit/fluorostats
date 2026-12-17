// An analysis's named presets as the catalog serves them (`catalog_model.PresetEntry`), kept beside
// types.ts (which stays within its size limit) and merged into its `Analysis`.

/** One preset: its name in words, the settings it fills, where they were chosen (Methods) and that in a few words. */
export interface AnalysisPreset {
  label: string;
  settings: Record<string, unknown>;
  evidence: string;
  summary: string;
  /** How values not chosen on this analysis's own data were derived ("" when they were). */
  derived?: string;
  /** The nucleus diameter (µm) it was chosen at, which the Nucleus diameter setting scales it from; null when none. */
  diameter_um?: number | null;
  /** The power of the diameter each size-dependent setting goes with (1 a length, 2 an area, 3 a volume), by name. */
  scales?: Record<string, number>;
}

/** The setting a preset chosen at a nucleus size is scaled by (`cli_diameter`). */
export const DIAMETER = "nucleus_diameter_um";

declare module "./types" {
  interface Analysis {
    /** Its named presets (`presets.PRESETS`), by name. */
    presets?: Record<string, AnalysisPreset>;
  }
}
