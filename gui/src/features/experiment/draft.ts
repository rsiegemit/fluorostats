// The experiment draft's shape: conditions, their blanks and their stacks. The reducer that edits it
// lives in model.ts and stackEdits.ts, which both read these types.

import type { Role } from "@/api/types";

export interface DraftStack {
  id: string;
  path: string;
  /** A label the user typed; null means the default (`stackLabel`). */
  label: string | null;
  role: Role;
  /** Why this stack looks like an extra field, until accepted or dismissed. */
  suggestion: string | null;
  /** Named like a label image or mask (ground truth): Run asks whether to measure it. */
  labels?: boolean;
  /** One time point of a time-lapse file (counted from 0), measured as a sample of its own. */
  timePoint?: number;
}

export interface Condition {
  id: string;
  name: string;
  /** Index into the condition series colours (0-based, --c-1 is 0; CONTROL_SERIES is the control's grey). */
  color: number;
  /** The user chose `color`: it stays when conditions move, and the run's figures draw it (`colorChosen`). */
  colorChosen?: boolean;
  blanks: string[];
  /** Blanks found for it but set aside (imaged unlike most of its stacks when it was filled): offered again when its stacks change. */
  setAside?: string[];
  stacks: DraftStack[];
}

export interface Draft {
  conditions: Condition[];
  /** The data folder the experiment came from, when it came from one. */
  folder: string | null;
  /** The id of the control condition (the reference the others are read against), or null. */
  control: string | null;
  /** The conditions were read from the file names ("Split by file name"), as `--condition-from filename` does: the run's record
      says so, until a condition is edited (`reducer`). */
  namedBy?: "filename";
  /** The stacks the user left out of the run, by path, for the run's record. */
  leftOut?: string[];
  /** Each left-out stack as it was and the condition it came from, so Experiment keeps showing it and can put it back. */
  leftOutStacks?: LeftOutStack[];
  /** Why a left-out stack was left out, by path, when a step other than the user's own choice left it out ("could not be
      read: …", "no live or dead dye in its channel names"); one not named here the user left out. */
  leftOutWhy?: Record<string, string>;
}

export interface LeftOutStack {
  stack: DraftStack;
  /** The id of the condition it was in; null for a file set aside by the fill, which was in none. */
  from: string | null;
  /** That condition's name, to find it again when its id changed (a draft restored after a restart). */
  fromName?: string;
}
