// Types of the FluoroStats GUI API (src/fluorostats/gui/*.py), the field names the Pydantic models': keep in step.

export type Scalar = number | string | boolean | null;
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
  /** The user chose `color` (`colors.COLOR_CHOSEN`): the figures draw it, a palette colour too. */
  color_chosen?: boolean;
  background?: string | string[];
  /** The condition the others are read against (at most one group). */
  control?: boolean;
  /** Read from the file names, as --condition-from filename does (`cli_paths.NAMED_BY`). */
  named_by?: "filename";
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
