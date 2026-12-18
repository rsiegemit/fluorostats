// Types of the FluoroStats GUI API (src/fluorostats/gui/*.py), the field names the Pydantic models': keep in step.
import type { PictureInfo, PlanesInfo, UnitInfo } from "./planes"; export type { Planes } from "./planes"; // prettier-ignore

export type EntryKind = "folder" | "volume" | "image" | "manifest" | "run" | "other";

export interface Entry {
  name: string;
  path: string;
  kind: EntryKind;
  size: number | null;
  modified: number;
  format: string | null;
  reader_missing: string | null;
  /** An image named after a raw stack beside it, or a picture saved again lossier: never read; `derived_from` names that file. */
  derived?: boolean; derived_from?: string | null;
  /** Named like a label image or mask: ground truth to score a segmentation against, so Run asks before measuring it; `label_of`: the image beside it that it labels, which a folder run leaves out of its samples unless told otherwise. */
  labels?: boolean; label_of?: string | null;
  /** The stack whose plane this file is, saved plane by plane beside other images (`plane_of`): a run refuses it, never measures it as a sample. The stacks a folder export holds (`stacks`): a folder of the planes of several is a folder of stacks, as a condition folder is, not a stack. */
  plane_of?: string | null; stacks?: number;
  /** A network volume mounted here, listed by name only: read only when the user opens it. */
  network?: boolean;
}

/** A readable file format (`io.FORMATS`); `name` is what `Entry.format` names. */
export interface FileFormat {
  name: string;
  extensions: string[];
  reader: string | null;
  extra: string | null;
  /** The command that installs the reader package. */
  install: string | null;
  reader_missing: boolean;
}

export interface Listing {
  path: string;
  parent: string | null;
  entries: Entry[];
  /** The folder is a run's, or inside one: its tables are the run's. */
  in_run?: boolean;
  /** What the folder itself is (a folder, a run's, a stack held as a folder): how a chosen folder opens when its parent may not be read. */
  kind?: EntryKind;
}

export interface Roots {
  roots: string[];
  workdir: string;
  /** Where browsing starts when nothing was opened before (Documents, not the whole home folder). */
  start?: string;
  /** The folders among `roots` the user chose in the desktop app: each a dataset (or a stack's folder), never a library of them. */
  granted?: string[];
}

/** What the data guard says of a run kept in a folder (`GET /api/data-folder`): the folder that is data (it, or the one it lies in), and what it holds. */
export interface DataFolder {
  folder: string | null;
  holds: string | null;
}

export type Axis = "z" | "y" | "x";

export interface ChannelInfo {
  index: number;
  name: string;
  display_min: number;
  display_max: number;
}

export interface StackMeta extends PlanesInfo, PictureInfo, Pick<UnitInfo, "missing_axes"> {
  path: string;
  name: string;
  shape: [number, number, number, number]; // C, Z, Y, X
  dtype: string;
  voxel_size_um: [number, number, number]; // z, y, x
  voxel_size_source: string;
  channels: ChannelInfo[];
  warnings: string[];
  /** Why a Live/Dead run would take this stack's live or dead channel by position (no dye name shows it); empty when both are named. */
  live_dead_note?: string;
}

/** How a stack was imaged, as its thumbnail or its header says (`stacks.imaging`). */
export interface Imaging extends PlanesInfo, UnitInfo {
  /** (C, Z, Y, X). */
  shape: [number, number, number, number];
  /** µm, (Z, Y, X). */
  voxel_um: [number, number, number];
  /** The voxel size was read from the file on every axis. */
  calibrated: boolean;
  channels: string[];
  /** The one value of the drawn channel when every voxel holds it (an all-zero stack), else null (and null from a header: no pixel read). */
  constant: number | null;
  /** Each channel's signal-to-noise (`stacks.snr`: brightest voxels above the median, in noise units; noise alone
      stands about 3 above); null where it cannot be measured, absent or null for a stack known by its header alone. */
  snr?: (number | null)[] | null;
}

/** What a stack's file header says before its pixels are read (`POST /api/stack/headers`): read, with how it was
    imaged; unreadable, with why; or unknown (a format read only with its pixels: its picture answers). */
export interface StackHeader {
  path: string;
  state: "read" | "unreadable" | "unknown";
  reason: string;
  imaging: Imaging | null;
  /** Its channels as the app names them ("Channel 1" for an unnamed one), and why a Live/Dead run could not tell their live and dead channels (`viability.channel_note`; "" when it can): from the header alone. */
  channel_labels?: string[];
  live_dead_note?: string;
  series?: number; // the images the file holds (an OME-TIFF's series): a folder analysis measures each as a sample
}

export interface Histogram {
  counts: number[];
  display_min: number;
  display_max: number;
}

export interface VolumeData {
  data: Uint8Array; // Z, Y, X order
  shape: [number, number, number];
  spacing_um: [number, number, number];
}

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

export type Scalar = number | string | boolean | null;

export interface PreviewOut {
  id: string;
  seconds: number;
  scale: number; // stack pixels per preview-grid pixel in Y and X
  shape: [number, number, number]; // the preview grid's (z, y, x) planes: the overlay has no plane past them
  summary: Record<string, Scalar>;
  table: Record<string, Scalar>[];
  warnings: string[];
  per_slice?: number[]; // how many structures each z slice cuts through, top slice first (3D previews)
  region?: Region | null; // the central region previewed, [y0, y1, x0, x1] in stack pixels; null for the whole stack
  objects?: number | null; // how many objects it counted, which the viewer can show one by one; null or absent: none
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
  /** The one value every voxel of the channel holds (no signal to measure), else null; and the channel it measured, as a run records it (`channel_used`), for Methods to name. Both absent from an older server. */
  constant?: number | null; channel_used?: string;
}

export interface Mesh {
  positions: Float32Array; // x, y, z in µm
  indices: Uint32Array;
  inks?: Uint8Array; // counted objects: each vertex's ink, 1 to the number of --object-* inks
}

export type CommandId = "stats" | "power" | "figure" | "project" | "render" | "agreement" | "validate" | "join";

/** One kind of a command (a figure kind): the settings it takes and their defaults. */
export interface Variant {
  id: string;
  label: string;
  help: string;
  takes: string[];
  defaults: Record<string, unknown>;
  /** The column settings it cannot draw without. */
  required?: string[];
  /** Columns a table must have for the kind to be offered at all (a stain column for Measures by stain). */
  offered_with?: string[];
}

/** A table or stack command the GUI runs as a job (src/fluorostats/gui/commands.py). */
export interface Command {
  id: CommandId;
  title: string;
  summary: string;
  input: "table" | "stack" | "labels";
  params: Param[];
  variants: Variant[];
  /** The columns a column setting left empty falls back on, first present first. */
  column_defaults: Record<string, string[]>;
  /** The tables it writes, in reading order, with their titles (and for stats, the analysis that writes each). */
  outputs: CommandOutput[];
}

export interface CommandOutput {
  file: string;
  title: string;
  analysis: string | null;
}

/** A colour a condition can take (Okabe-Ito). */
export interface Swatch {
  name: string;
  hex: string;
}

export type JobKind = AnalysisId | CommandId;
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "interrupted";

export interface Job {
  id: string;
  kind: JobKind;
  label: string;
  status: JobStatus;
  created: number;
  started: number | null;
  finished: number | null;
  returncode: number | null;
  output_dir: string;
  total: number | null;
  measured?: number | null; // the images the record lists as measured (a container once per image it holds); `total` counts files
  done: number;
  workers?: number | null; // stacks analysed side by side (as the run chooses its workers), when known
  error: string | null;
  /** The run recorded itself (run_config.json): a failed one may still have results. */
  record?: boolean;
  /** It saved its objects as label images: another run can be scored against it. */
  labels?: boolean;
  /** What it read: an experiment's data folder, a folder analysis's folder, a command's file. */
  source?: string | null;
  /** The run whose outputs a table or stack command read: this is a side run of it. */
  parent?: string | null;
  /** Possible extra fields the experiment still counted as samples (by label). */
  flagged?: string[];
  /** Stacks the user left out of the experiment (by path). */
  left_out?: string[];
  /** Those of `left_out` left out because they could not be read or measured. */
  skipped?: string[];
  /** Why each stack of `left_out` was left out, by path ("left out by you", "could not be read: …"); absent on an older job. */
  left_out_why?: Record<string, string>;
  /** A run repeated at another value of one setting: which, the value, and the repeated run's output folder. */
  sweep?: SweepNote | null;
  /** The job this one waits for (a repeat's score waits for the repeat). */
  after?: string | null;
}

export interface SweepNote {
  setting: string;
  /** A number, a choice (`"li"`), or for a folder sweep the folder read. */
  value: number | string;
  parent: string;
}

/** One run of a sweep: its value (a choice's or folder's place in `Sweep.names`), folder and state (the repeated run is `parent`). */
export interface SweepRun {
  value: number;
  path: string;
  job: string | null;
  status: string;
  parent: boolean;
  /** The status of its latest score against a ground truth, when it was scored. */
  score?: string | null;
  /** The setting's value itself (a number, a choice, a folder): a value whose run did not finish is run again with it. */
  setting_value?: number | string | null;
  /** Why a failed run is not read as a value of the sweep (it stopped before its tables were whole); null when it is read. */
  reason?: string | null;
}

/** The folder a folder run read, when it can be repeated on the folders beside it, or why it cannot (`sweeps.folder_sweep`). */
export interface FolderSweep {
  folder: string | null;
  why: string | null;
  /** Why the run cannot be repeated now (what it read is gone); null when it can. */
  refused?: string | null;
  /** The folder it read, which is gone (moved): the user can say where it is now. */
  missing?: string | null;
}

/** Whether a results folder no job ran can be repeated from its record (`repeats.record_repeat`). */
export interface RecordRepeat {
  /** Why it cannot be repeated (an input gone, no record); null when it can. */
  why: string | null;
  /** The folder a folder analysis read whole: it can be repeated on the folders beside it. */
  folder: string | null;
  /** Why a folder analysis cannot be repeated on other folders. */
  folder_why: string | null;
  /** The folder a folder run read, which is not there now (moved): the user can say where it is. */
  missing?: string | null;
}

/** One run's score over all its images, with its bootstrap 95% interval (validation_summary.csv). */
export interface SweepScore {
  value: number;
  measure: string;
  mean: number | null;
  ci_low: number | null;
  ci_high: number | null;
  n: number;
}

/** One measure's Kruskal–Wallis test across its conditions (`gui/omnibus.py`); `q` corrected across the measures sent. */
export interface Omnibus {
  measure: string;
  h: number | null;
  df: number;
  p: number | null;
  q: number | null;
  /** "exact", "permutation" (seeded), "chi-squared approximation"; "" when not tested. */
  p_method: string;
  /** p, and the q from it, only an upper bound: no random arrangement reached H. */
  p_bound: boolean;
  n: number;
  n_groups: number;
  reason: string;
}

/** A sweep read back from its runs' own tables (`gui/sweeps.py`). */
export interface Sweep {
  tool: string;
  setting: string;
  label: string;
  unit: string | null;
  parent: string;
  /** What was varied: a number setting, a choice (the threshold method), or the folder read. */
  kind?: "number" | "choice" | "folder";
  /** A choice's or folder's name at each place (`SweepRun.value`); empty for a number setting. */
  names?: string[];
  conditions: string[];
  /** The runs' measures, as per-sample columns; `separate`: those tested in a family of their own (shown under "Tested separately"). */
  measures: string[];
  separate?: string[];
  runs: SweepRun[];
  /** `censored`: samples whose value lies beyond the depths sampled (right-censored λ), left out of `mean` and `n`. */
  means: { value: number; measure: string; condition: string; mean: number | null; sem: number | null; n: number; censored?: number }[];
  contrasts: { value: number; measure: string; group_a: string; group_b: string; cliffs_delta: number | null; p: number | null; q: number | null }[];
  /** `q`: the trend's p corrected over the run's measures at that value (Benjamini–Hochberg). */
  trends: { value: number; measure: string; rho: number | null; p: number | null; q?: number | null; n: number; method?: string | null; reason?: string | null }[];
  /** Each value's Kruskal–Wallis test of a measure across all conditions, from its run's omnibus.csv (three or more conditions). */
  omnibus?: { value: number; measure: string; h: number | null; p: number | null; q: number | null; p_bound?: boolean }[];
  /** Each scored run's scores against its ground truth. */
  scores?: SweepScore[];
  /** Why no test or trend of the sweep is read (time points counted as samples), and the independent files behind each condition then. */
  untested?: string | null;
  files?: Record<string, number>;
  /** A value's exact trend count is still being made: its trend is a preview's meanwhile (labelled), and the sweep is read again. */
  pending?: boolean;
  /** The measures some runs did not make, each with the values (`SweepRun.value`) that lack it. */
  unshared?: Record<string, number[]>;
}
/** Before a repeat or re-run writes among the user's data: the very folders named, agreed; or kept with the app's runs. */
export type DataAnswer = { confirm_output?: string[]; in_runs?: boolean };

export interface JobIn {
  kind: JobKind;
  label?: string;
  output_dir?: string | null;
  /** The output folder the user agreed, in a question that named it, to write although the run reads its data from there. */
  confirm_output?: string | null;
  manifest?: Manifest | null;
  input_dir?: string | null;
  /** The table or stack of a table or stack command. */
  input_file?: string | null;
  /** The figure kind of `figure`. */
  variant?: string | null;
  /** Give back an earlier job with the same kind, input, settings and output (running or finished) rather than run it again. */
  reuse?: boolean;
  /** What an experiment records beyond its manifest (`runNotes`). */
  flagged?: string[];
  left_out?: string[];
  /** Those of `left_out` left out because they cannot be read or measured: the run's record says it is incomplete. */
  skipped?: string[];
  /** Why each stack of `left_out` was left out, by path: the run's record keeps it. */
  left_out_why?: Record<string, string>;
  /** A depth run's AUC windows were fitted to its shallowest counted stack, this deep (µm): its record keeps it. */
  windows_fitted_um?: number;
  /** A folder analysis run on an experiment's conditions (quant --conditions): its groups, as a manifest's. */
  groups?: ManifestGroup[];
  params?: Record<string, unknown>;
}

/**
 * A stack's role in a manifest group (`manifest.ROLE_PRIMARY`, `ROLE_AUX`): a sample the tests
 * count, or an extra field measured and drawn beside them. Each analysis's allowed roles are its catalog `roles`.
 */
export const ROLE = { primary: "primary", aux: "aux" } as const;
export type Role = (typeof ROLE)[keyof typeof ROLE];

// A batch manifest (depth / viability / domains); the server validates it.
export interface ManifestStack {
  label: string;
  path: string;
  role?: Role;
  /** One time point of a time-lapse file, counted from 0. */
  time_point?: number;
}

export interface ManifestGroup {
  name: string;
  color?: string;
  color_chosen?: boolean; // the user chose `color` (`colors.COLOR_CHOSEN`): the figures draw it, a palette colour too
  background?: string | string[];
  control?: boolean; named_by?: "filename"; // control: the condition the others are read against (at most one group); named_by: read from the file names, as --condition-from filename does (`cli_paths.NAMED_BY`)
  stacks: ManifestStack[];
}

export interface Manifest {
  title?: string;
  groups: ManifestGroup[];
  [setting: string]: unknown;
}

export interface Problems {
  ok: boolean;
  problems: string[];
}

export interface RunFile {
  name: string;
  path: string;
  kind: "table" | "image" | "pdf" | "vector" | "mesh" | "record" | "text" | "other";
  size: number;
}

export interface Run {
  path: string;
  tool: string | null;
  config: Record<string, unknown> | null;
  files: RunFile[];
  /** More files exist than were listed. */
  truncated?: boolean;
  /** Why ``config`` could not be read (e.g. a malformed run_config.json). */
  warning?: string | null;
  /** The record names no analysis (an older run): `tool`, also put in `config`, was read from its tables. */
  tool_inferred?: boolean;
}

export interface Table {
  columns: string[];
  rows: Scalar[][];
  truncated: boolean;
  /** The file's data rows, of which `rows` are the first (as the server reads them). */
  total?: number;
}
