// Types of the FluoroStats GUI API (src/fluorostats/gui/*.py), the field names the Pydantic models': keep in step.
import type { AnalysisId, Param } from "./analysisTypes";
import type { Manifest, ManifestGroup } from "./runTypes";
import type { SweepNote } from "./sweepTypes";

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
  /** The images the record lists as measured (a container once per image it holds); `total` counts files. */
  measured?: number | null;
  done: number;
  /** Stacks analysed side by side (as the run chooses its workers), when known. */
  workers?: number | null;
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
