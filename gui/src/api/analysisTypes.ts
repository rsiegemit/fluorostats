// Types of the FluoroStats GUI API (src/fluorostats/gui/*.py), the field names the Pydantic models': keep in step.
import type { Role, Scalar } from "./runTypes";

export type ParamKind =
  | "number"
  | "integer"
  | "choice"
  | "boolean"
  | "text"
  | "channel"
  | "windows"
  /** several of the choices */
  | "choices"
  /** a fixed count (`count`) of numbers */
  | "numbers"
  /** one column of the input table */
  | "column"
  /** one numeric column of the input table: a measure */
  | "metric"
  /** several columns of the input table */
  | "columns"
  /** several numeric columns of the input table */
  | "metrics"
  /** one value of the group column */
  | "group"
  /** a colour, as #rrggbb */
  | "color"
  /** rows to keep, each "COLUMN=VALUE" of the input table */
  | "filters"
  /** a measure's rows to keep for it alone, each "METRIC:COLUMN=VALUE" (its validity column) */
  | "measure_filters"
  /** groups of the group column in an order, comma-separated */
  | "order"
  /** a second input file (an image or stack), chosen in the library */
  | "file"
  /** a second input table (a CSV), chosen in the library */
  | "table"
  /** a second input folder, chosen in the library */
  | "folder";

export interface Param {
  name: string;
  label: string;
  help: string;
  kind: ParamKind;
  default: unknown;
  /** The slider's range: a convenience, which may be narrower than what is accepted. */
  min: number | null;
  max: number | null;
  /** The lowest and highest values the command accepts (null: no bound). */
  lowest?: number | null;
  highest?: number | null;
  /** The value must be strictly above `lowest` / below `highest`. */
  lowest_open?: boolean;
  highest_open?: boolean;
  step: number | null;
  unit: string | null;
  choices: string[] | null;
  choice_labels: Record<string, string> | null;
  advanced: boolean;
  invert: boolean;
  /** "numbers": how many. */
  count?: number | null;
  /** Shown only when another setting holds a value: "<setting>=<value>". */
  needs?: string | null;
  /** The manifest object this setting is written under ("params", "seg"); null: the top level. */
  group?: string | null;
  /** The command cannot run while this setting, when shown, is unset. */
  required?: boolean;
  /** Set by where the form is opened, never shown. */
  fixed?: boolean;
  /** A second input that is a folder when another setting holds a value: "<setting>=<value>". */
  folder_when?: string | null;
  /** Needed when the input table has more groups than this. */
  needed_above_groups?: number | null;
  /** The command-line option it sets ("--stratum"), for refusals that name it. */
  flag?: string | null;
}

export type AnalysisId = "domains" | "depth" | "viability" | "quant3d" | "quant2d";

export interface Analysis {
  id: AnalysisId;
  title: string;
  summary: string;
  input: "folder" | "manifest";
  needs: string;
  params: Param[];
  /** The run takes a blank (no-dye) stack per condition. */
  uses_blank: boolean;
  /** `/api/preview/<id>` runs it live on one stack. */
  previewable: boolean;
  /** The per-stack metrics the run compares between conditions (depth: `metric` values of contrasts.csv). */
  tested_metrics: string[];
  /** The per-stack columns each opt-in setting adds, by setting (quant analyses). */
  optional_metrics?: Record<string, string[]>;
  /** Metrics the run tests in their own family, apart from the main ones (Live/Dead's dead coverage). */
  secondary_metrics?: string[];
  /** Whether those are the analysis's own secondary measures, tested in every run, rather than measures switched on for one. */
  secondary_built_in?: boolean;
  /** The most general analysis for its planes (`planes`), opened when the data suits no other. */
  general?: boolean;
  /** The top-level keys its batch manifest accepts ([] for folder analyses). */
  manifest_fields: string[];
  /** The keys each manifest group accepts. */
  group_fields: string[];
  /** The roles a manifest stack may take (`ROLE` values; [] for folder analyses). */
  roles?: Role[];
  /** The settings its live preview takes (the preview request model's fields). */
  preview_fields?: string[];
  /** The tables a run writes, by what each holds ("per_sample", "comparisons", …), as its driver names them. */
  outputs: Record<string, string>;
  /** Each of those tables in words, by the same roles ("Per stack"): how the interface names them. */
  output_labels?: Record<string, string>;
  /** Its blank is a no-dye stack (a dye's penetration), not a no-signal image. */
  blank_is_dye?: boolean;
  /** A stack opened from a run is previewed against the run's blanks, averaged. */
  several_blanks?: boolean;
  /** It records an experiment's extra fields (role "aux") without measuring them. */
  extras_unmeasured?: boolean;
  /** Its run draws per-stack figures as it goes, which a stop keeps. */
  stack_figures?: boolean;
  /** Its structure sizes are fitted to the stacks' pixels and field. */
  fits_field_scale?: boolean;
  /** Its live and dead channels are checked from the stacks' metadata before a run. */
  checks_live_dead?: boolean;
  /** It integrates and fits each stack's profile over depth windows (AUC windows, the λ fit). */
  fits_windows?: boolean;
  /** Where each stack's surface lies is checked before a run (a sample that starts above the gel). */
  surface_check?: boolean;
  /** What it measures: single 2D images, z-stacks, or either (null). */
  planes?: "2d" | "3d" | null;
  /** Its stacks are checked against their condition's blanks before a run. */
  blank_check?: boolean;
  /** The classes its preview outlines, in the overlay's order. */
  found_classes?: ("found" | "live" | "dead")[];
  /** Its run can save each stack's objects as label images (which a segmentation is scored from). */
  saves_labels?: boolean;
  /** The fewest ordered conditions a trend over its results is tested across (`stats_trend.MIN_GROUPS`). */
  trend_min_groups?: number;
  /** The engine's rank-test limits (`stats_omnibus.MIN_GROUPS`, `stats.EXACT_MAX_N`, `stats_omnibus.MIN_CHI2_SIZE`): `lib/omnibusMin`. */
  test_limits?: { omnibus_min_groups: number; exact_max_n: number; chi2_min_size: number; sd_below_n: number };
}

export interface PreviewOut {
  id: string;
  seconds: number;
  /** Stack pixels per preview-grid pixel in Y and X. */
  scale: number;
  /** The preview grid's (z, y, x) planes: the overlay has no plane past them. */
  shape: [number, number, number];
  summary: Record<string, Scalar>;
  table: Record<string, Scalar>[];
  warnings: string[];
  /** How many structures each z slice cuts through, top slice first (3D previews). */
  per_slice?: number[];
  /** The central region previewed, [y0, y1, x0, x1] in stack pixels; null for the whole stack. */
  region?: Region | null;
  /** How many objects it counted, which the viewer can show one by one; null or absent: none. */
  objects?: number | null;
}

export type Region = [number, number, number, number]; // [y0, y1, x0, x1] in stack pixels

/** What a preview of a stack would need before it runs (src/fluorostats/gui/budget.py). */
export interface PreviewEstimate {
  peak_bytes: number;
  /** What the stack and its analysis add to the program's own memory: the figure said when the preview fits. */
  analysis_bytes: number;
  /** The share of this computer's memory a preview or a run may fill; null when unknown. */
  limit_bytes: number | null;
  seconds: number;
  fits: boolean;
  /** The smallest pooling that fits; null when none up to 8 does. */
  downsample_xy: number | null;
  /** A central region that fits at these settings; null when the whole stack fits. */
  region: Region | null;
  region_seconds: number | null;
}

export interface DepthOut {
  seconds: number;
  profile: {
    depth_um: number[];
    raw_mean: (number | null)[];
    bg_subtracted: (number | null)[];
    normalized: (number | null)[];
  };
  auc: Record<string, { absolute: number | null; normalized: number | null; covered_um: number; width_um: number }>;
  /** `censored`: "above" when λ is longer than the stack is deep (right-censored at `bound_um`), "below" when shorter than a z-step, else "".
      `reason`: why no λ is accepted, in words (`depth.lambda_reason`); "" when one is. */
  fit: { lambda_um: number | null; I0: number | null; r_squared: number | null; fit_ok: boolean; censored?: string; bound_um?: number | null; reason?: string };
  surface: { surface_mode: string; surface_offset_um: number | null; surface_censored_fraction: number | null; starts_above_surface?: boolean | null };
  /** The fit is accepted (`fit_ok`) at this R² or above. */
  r2_threshold: number;
  /** The AUC windows computed, in request order; `label` is the key of `auc`. */
  windows: { label: string; title: string }[];
  warnings: string[];
  /** The one value every voxel of the channel holds (no signal to measure), else null; absent from an older server. */
  constant?: number | null;
  /** The channel it measured, as a run records it, for Methods to name; absent from an older server. */
  channel_used?: string;
}

export interface Mesh {
  positions: Float32Array; // x, y, z in µm
  indices: Uint32Array;
  /** Counted objects: each vertex's ink, 1 to the number of --object-* inks. */
  inks?: Uint8Array;
}
