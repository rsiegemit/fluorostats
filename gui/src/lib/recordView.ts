// What `readRecord` makes of a run's record (run_config.json): the shapes the Record panel and Methods read.

import type { AutoLeftOut, SkippedFile } from "./recordLeftOut";

/** One recorded setting in words. */
export interface Setting {
  key: string;
  label: string;
  value: string;
}

export interface Condition {
  name: string;
  primary: number;
  aux: number;
  background: string[];
  /** The condition the user named the control (a reference for display: grey, the others set against it); never changes a test. */
  control?: boolean;
  /** The files its time points are of, when a time-lapse's time points were counted as samples (`primary` then counts time points). */
  files?: number;
  /** How its name was read, when the run recorded it (`cli_paths.NAMED_BY`: "filename", as `--condition-from filename`). */
  namedBy?: string;
}

export interface RecordView {
  tool: string | null;
  toolLabel: string;
  complete: boolean;
  version: string | null;
  commit: string | null;
  python: string | null;
  /** The GPU the run computed on, its name and library versions in words (`backend.record`); null for a run on the CPU. */
  gpu: string | null;
  manifest: string | null;
  title: string | null;
  settings: Setting[];
  conditions: Condition[];
  /** `measured`: the entries the record lists, a container or plane folder once per image it holds (`paths` names each once). */
  inputs: { label: string; paths: string[]; measured?: number }[];
  outputDir: string | null;
  /** A repeat of another run at another value of one setting: that setting and value in words ("Sensitivity 1.3"),
      and the results folder of the run it repeats; null for any other run (r13 walk-3 R13-7). */
  sweep: { at: string; parent: string | null } | null;
  packages: [string, string][];
  readers: [string, boolean][];
  /** The recorded channel names, by index. */
  channelNames: string[];
  /** A blank (no-dye) stack was subtracted: a condition or the files read name one. */
  blanked: boolean;
  /** How many blank files the files read name: the blanks of a record with no conditions of its own (an Explore preview), averaged when several. */
  blankFiles: number;
  /** When others had a blank, the conditions that had none, so were not background-subtracted. */
  unblanked: string[];
  /** Files a folder run found but left out of its samples, chosen as blanks before the run (`--leave-out`; their paths). */
  blanksLeftOut: string[];
  /** Files a run found but could not measure (its failures.csv, by name): never counted as measured. Not in run_config.json: the caller gives them. */
  skipped?: readonly SkippedFile[];
  /** Files measured as samples whose names look like blanks (no-dye controls): kept as samples (their paths). */
  blankNamedSamples: string[];
  /** The stacks the run read as samples (`files_read`), so a left-out file named like one is said with its folder. */
  samplePaths: string[];
  /** Stacks of a depth run deeper than their blank reaches: past it, the blank's last level was subtracted. */
  shortBlanks: ShortBlank[];
  /** Stacks of a depth run whose blank was imaged at another (Y, X) size: only its per-slice level was subtracted. */
  sizedBlanks: SizedBlank[];
  /** Live/Dead stacks whose live or dead channel no dye name identified (`channel_flags`): taken by position. */
  channelFlags: ChannelFlag[];
  /** Live/Dead stacks whose live or dead channel only a laser line or colour named (`channel_guesses`): a guess. */
  channelGuesses: ChannelGuess[];
  /** The fewest and most z slices of a run's stacks (`n_slices`; 1: single planes); null when not recorded. */
  slices: { min: number; max: number } | null;
  /** The shallowest and deepest measured stack of a depth run, in µm (`stack_depth_um`); null when not recorded. */
  stackDepths: { shallowest: number; deepest: number } | null;
  /** The depth (µm) a depth run's AUC windows were fitted to, its shallowest counted stack (`auc_windows_fitted_to_um`); null when not fitted or not recorded. */
  windowsFittedTo: number | null;
  /** Files a folder run left out of its samples as label images or masks (`label_images_left_out`; their paths). */
  labelsLeftOut: string[];
  /** Files a folder run left out by itself (`left_out_auto`, `cli_paths.find_samples`): each file, why, and the copy measured in its place. */
  autoLeftOut: AutoLeftOut[];
  /** Extra fields (never in the statistics) a run could not measure (`extra_fields_not_measured`): each file and why. */
  auxNotMeasured: { file: string; error: string }[];
  /** Stacks the user left out of the experiment before it ran (the job's `left_out`; paths). Not in run_config.json: the caller gives them. */
  leftOut?: readonly string[];
  /** How many of a depth run's measured stacks had λ beyond the depths sampled (right-censored); null when not read. Not in run_config.json. */
  censored?: number | null;
  /** The fewest z slices of a depth run's measured stacks (its per-stack table's `n_slices`); null when not read. Not in run_config.json. */
  fewestSlices?: number | null;
  /** How many of a depth run's measured stacks had no accepted λ fit (λ beyond the stack aside), of how many; null when not read. Not in run_config.json. */
  rejected?: { n: number; of: number } | null;
  /** The dataset's folder (the input folder, else the deepest folder holding every stack and blank), which the Record's blank names are relative to; null when none is shared. */
  datasetFolder?: string | null;
  /** The channels a 2D or 3D run left to itself measured, by name (its per-sample table's `channel_used`). Not in run_config.json. */
  channelsUsed?: readonly string[];
  /** Each condition's n as the run's per-sample table counts it (primary rows); a folder run's record does not say. Not in run_config.json. */
  counted?: readonly (readonly [string, number])[];
  /** Each condition's files, when the run counted a time-lapse's time points as samples (its per-sample table). Not in run_config.json. */
  countedFiles?: readonly (readonly [string, number])[];
}

/** A Live/Dead stack whose channels were taken by position; `kept` when it entered the means and tests (role primary). */
export interface ChannelFlag {
  stack: string;
  kept: boolean;
  /** The roles taken by position ("live", "dead"), as its note says; empty when the note does not say. */
  roles: string[];
  /** The channel each role was taken from (index), when known (a preview's warning says it). */
  taken?: Partial<Record<"live" | "dead", number>>;
}

/** A Live/Dead stack whose live or dead channel only a laser line or colour named ("488 nm"): each such role and its channel's name. */
export interface ChannelGuess {
  stack: string;
  roles: Partial<Record<"live" | "dead", string>>;
}

/** A stack deeper than its blank (depth µm from the surface). */
export interface ShortBlank {
  group: string;
  stack: string;
  blankDepth: number;
  stackDepth: number;
}

/** A stack whose blank was imaged at another size ((Y, X) pixels of each). */
export interface SizedBlank {
  group: string;
  stack: string;
  stackYX: [number, number];
  blankYX: [number, number];
}
