// Types of the FluoroStats GUI API (src/fluorostats/gui/*.py). Keep in step with
// the Pydantic models there: the field names are the server's.

export type EntryKind = "folder" | "volume" | "image" | "manifest" | "run" | "other";

export interface Entry {
  name: string;
  path: string;
  kind: EntryKind;
  size: number | null;
  modified: number;
  format: string | null;
  reader_missing: string | null;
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
}

export interface Roots {
  roots: string[];
  workdir: string;
}

export type Axis = "z" | "y" | "x";

export interface ChannelInfo {
  index: number;
  name: string;
  display_min: number;
  display_max: number;
}

export interface StackMeta {
  path: string;
  name: string;
  shape: [number, number, number, number]; // C, Z, Y, X
  dtype: string;
  voxel_size_um: [number, number, number]; // z, y, x
  voxel_size_source: string;
  channels: ChannelInfo[];
  warnings: string[];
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

export type ParamKind = "number" | "integer" | "choice" | "boolean" | "text" | "channel" | "windows";

export interface Param {
  name: string;
  label: string;
  help: string;
  kind: ParamKind;
  default: unknown;
  min: number | null;
  max: number | null;
  step: number | null;
  unit: string | null;
  choices: string[] | null;
  choice_labels: Record<string, string> | null;
  advanced: boolean;
  invert: boolean;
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
  /** The top-level keys its batch manifest accepts ([] for folder analyses). */
  manifest_fields: string[];
  /** The keys each manifest group accepts. */
  group_fields: string[];
}

export type Scalar = number | string | boolean | null;

export interface PreviewOut {
  id: string;
  seconds: number;
  scale: number; // stack pixels per preview-grid pixel in Y and X
  summary: Record<string, Scalar>;
  table: Record<string, Scalar>[];
  warnings: string[];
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
  fit: { lambda_um: number | null; I0: number | null; r_squared: number | null; fit_ok: boolean };
  surface: { surface_mode: string; surface_offset_um: number | null; surface_censored_fraction: number | null };
  /** The fit is accepted (`fit_ok`) at this R² or above. */
  r2_threshold: number;
  /** The AUC windows computed, in request order; `label` is the key of `auc`. */
  windows: { label: string; title: string }[];
  warnings: string[];
}

export interface Mesh {
  positions: Float32Array; // x, y, z in µm
  indices: Uint32Array;
}

export type JobKind = AnalysisId;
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
  done: number;
  error: string | null;
}

export interface JobIn {
  kind: JobKind;
  label?: string;
  output_dir?: string | null;
  manifest?: Manifest | null;
  input_dir?: string | null;
  params?: Record<string, unknown>;
}

// A batch manifest (depth / viability / domains); the server validates it.
export interface ManifestStack {
  label: string;
  path: string;
  role?: "primary" | "aux";
}

export interface ManifestGroup {
  name: string;
  color?: string;
  background?: string | string[];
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
  kind: "table" | "image" | "pdf" | "record" | "text" | "other";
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
}

export interface Table {
  columns: string[];
  rows: Scalar[][];
  truncated: boolean;
}
