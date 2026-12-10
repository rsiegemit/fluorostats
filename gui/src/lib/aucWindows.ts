// The depth analysis's area-under-the-curve windows in the GUI, fitted to the stacks at hand: the
// catalog's windows when every one lies within the shallowest stack, else windows taken from its
// depth, so a default 0-200 µm window is never reported for stacks 144 µm deep (where it would be
// the same integral as 0-144 µm under another name). Windows the user set are kept as set, and
// Experiment and the run's header say which stacks they reach past. The command line's defaults
// are not changed.

import type { StackMeta, Table } from "@/api/types";
import type { SettingValues } from "@/components";
import { pyG, windowTitle } from "./windows";

/** The setting that holds the windows. */
const WINDOWS = "auc_windows_um";

/** How deep a stack's profile reaches below its first slice, in µm: (slices − 1) × z step. */
export const stackDepthUm = (m: Pick<StackMeta, "shape" | "voxel_size_um">) => Math.max(0, m.shape[1] - 1) * m.voxel_size_um[0];

/** A depth rounded down to a tidy value: to 100 µm from 1000, to 10 from 20, to 5 from 5, else to 1 (never below the step). */
function tidy(um: number): number {
  const step = um >= 1000 ? 100 : um >= 20 ? 10 : um >= 5 ? 5 : 1;
  return Math.max(step, Math.floor(um / step) * step);
}

/** Whether a window ([start, end] or "full") lies within `depthUm`. */
const fits = (w: unknown, depthUm: number) => !Array.isArray(w) || (typeof w[1] === "number" && w[1] <= depthUm);

/**
 * `windows` when each lies within `depthUm` (or the depth is unknown); else half the depth, the depth and the
 * full profile, in tidy values ([0, 70], [0, 140], "full" for 144 µm).
 */
export function windowsForDepth(windows: unknown, depthUm: number | null): unknown {
  if (depthUm === null || !(depthUm > 0) || !Array.isArray(windows) || windows.every((w) => fits(w, depthUm))) return windows;
  const whole = tidy(depthUm);
  const half = tidy(depthUm / 2);
  return half < whole ? [[0, half], [0, whole], "full"] : [[0, whole], "full"];
}

/** `values` with their AUC windows fitted to `depthUm` (`windowsForDepth`); values without windows as they are. */
export function withDepthWindows(values: SettingValues, depthUm: number | null): SettingValues {
  const windows = windowsForDepth(values[WINDOWS], depthUm);
  return windows === values[WINDOWS] ? values : { ...values, [WINDOWS]: windows };
}

/** Whether the user set the windows themselves (`overrides`): kept as set, and said when they reach past stacks. */
export const windowsSet = (overrides: SettingValues | undefined) => overrides?.[WINDOWS] !== undefined;

/** A stack by name and how deep it reaches. */
export interface StackDepth {
  name: string;
  depthUm: number;
}

/** The most stacks named in a sentence; the rest are counted. */
const NAMED = 3;

const listed = (stacks: readonly string[]) => (stacks.length > NAMED ? `${stacks.slice(0, NAMED).join(", ")} and ${stacks.length - NAMED} more` : stacks.join(", "));

/**
 * A sentence per window in `values` that reaches past stacks: "The 0–200 µm window reaches past 3 stacks (a, b, c):
 * their area covers only their own depth, so it is not comparable with deeper stacks." Empty when every window fits.
 */
export function deepWindowNotes(values: SettingValues, stacks: readonly StackDepth[]): string[] {
  const windows = values[WINDOWS];
  if (!Array.isArray(windows)) return [];
  return windows.flatMap((w) => {
    if (!Array.isArray(w) || typeof w[0] !== "number" || typeof w[1] !== "number") return [];
    const short = stacks.filter((s) => s.depthUm < w[1]).map((s) => s.name);
    if (!short.length) return [];
    const one = short.length === 1;
    const own = one ? "its" : "their";
    return [`The ${pyG(w[0])}–${pyG(w[1])} µm window reaches past ${one ? "1 stack" : `${short.length} stacks`} (${listed(short)}): ${own} area covers only ${own} own depth, so it is not comparable with deeper stacks.`];
  });
}

/** From a depth run's per-stack table, each window some stacks did not reach (`window_complete_<window>` 0), with those stacks. */
export function windowReachWarnings(table: Table): { summary: string; detail: string }[] {
  const col = (name: string) => table.columns.indexOf(name);
  const [group, stack] = [col("group"), col("stack")];
  return table.columns.flatMap((c) => {
    const label = /^window_complete_(.+)$/.exec(c)?.[1];
    if (!label || label === "full") return [];
    const at = col(c);
    const covered = col(`window_covered_um_${label}`);
    const short = table.rows.filter((r) => r[at] !== null && Number(r[at]) === 0);
    if (!short.length) return [];
    const one = short.length === 1;
    const own = one ? "its" : "their";
    const who = short.map((r) => `${group >= 0 ? `${String(r[group] ?? "")} ` : ""}${String(r[stack] ?? "")}${covered >= 0 ? ` (to ${pyG(Number(r[covered]))} µm)` : ""}`.trim());
    return [
      {
        summary: `The ${windowTitle(label)} window reaches past ${one ? "1 stack" : `${short.length} stacks`}`,
        detail: `${who.join(", ")}: ${own} area covers only part of the window, so it is not comparable with deeper stacks.`,
      },
    ];
  });
}
