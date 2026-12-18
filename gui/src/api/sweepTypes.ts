// Types of the FluoroStats GUI API (src/fluorostats/gui/*.py), the field names the Pydantic models': keep in step.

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
