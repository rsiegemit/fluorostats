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

/** A tidy step for a depth: 100 µm from 1000, 10 from 20, 5 from 5, else 1. */
const tidyStep = (um: number) => (um >= 1000 ? 100 : um >= 20 ? 10 : um >= 5 ? 5 : 1);

/** A depth rounded down to a tidy value (never below the step): a window that must stay within the stack. */
function tidy(um: number): number {
  const step = tidyStep(um);
  return Math.max(step, Math.floor(um / step) * step);
}

/** A depth rounded to the nearest tidy value (never below the step): half of 139.2 µm is 70, not 60. */
function tidyNearest(um: number): number {
  const step = tidyStep(um);
  return Math.max(step, Math.round(um / step) * step);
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
  const half = tidyNearest(depthUm / 2);
  return half < whole ? [[0, half], [0, whole], "full"] : [[0, whole], "full"];
}

/** `values` with their AUC windows fitted to `depthUm` (`windowsForDepth`); values without windows as they are. */
export function withDepthWindows(values: SettingValues, depthUm: number | null): SettingValues {
  const windows = windowsForDepth(values[WINDOWS], depthUm);
  return windows === values[WINDOWS] ? values : { ...values, [WINDOWS]: windows };
}

/**
 * Explore's line on windows fitted to a folder's shallowest stack (`depthUm`): which windows, that depth, and that
 * Experiment fits them to its own stacks; null when `values` hold the catalog's windows (`catalog`) or windows that
 * are not the fit (the user's own), or the depth is unknown.
 */
export function fittedWindowsNote(catalog: unknown, values: SettingValues, depthUm: number | null): string | null {
  const windows = values[WINDOWS];
  const fit = windowsForDepth(catalog, depthUm);
  if (depthUm === null || fit === catalog || JSON.stringify(windows) !== JSON.stringify(fit) || !Array.isArray(fit)) return null;
  const ranges = fit.filter((w): w is number[] => Array.isArray(w)).map((w) => `${pyG(w[0]!)}–${pyG(w[1]!)}`);
  const said = ranges.length > 1 ? `${ranges.slice(0, -1).join(", ")} and ${ranges.at(-1)}` : ranges.join("");
  return `The AUC windows (${said} µm) fit the shallowest stack in this folder, ${pyG(depthUm)} µm deep; Experiment fits them to the shallowest stack it runs on.`;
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

/** Depths more than this share apart (a few slices more or less are the same protocol) make full-depth areas incomparable. */
const SPREAD = 0.05;

/** The range of `depths` ("139–475.2") when they differ by more than `SPREAD`, else null. */
function depthSpread(depths: readonly number[]): string | null {
  const finite = depths.filter(Number.isFinite);
  if (!finite.length) return null;
  const [lo, hi] = [Math.min(...finite), Math.max(...finite)];
  return hi - lo > SPREAD * hi ? `${pyG(lo)}–${pyG(hi)}` : null;
}

/** The sentence on a full-depth window over stacks of different depths, or none. */
function fullNote(windows: readonly unknown[], depths: readonly number[]): string[] {
  const spread = windows.includes("full") ? depthSpread(depths) : null;
  return spread ? [`The full-depth area spans ${spread} µm across stacks: each covers its own depth, so it is not comparable between stacks; compare a fixed window instead.`] : [];
}

/**
 * A sentence per window in `values` that reaches past stacks: "The 0–200 µm window reaches past 3 stacks (a, b, c):
 * their area covers only their own depth, so it is not comparable with deeper stacks."; and, for a full-depth window
 * over stacks of different depths, that its areas are not comparable. Empty when every window fits.
 */
export function deepWindowNotes(values: SettingValues, stacks: readonly StackDepth[]): string[] {
  const windows = values[WINDOWS];
  if (!Array.isArray(windows)) return [];
  const fixed = windows.flatMap((w) => {
    if (!Array.isArray(w) || typeof w[0] !== "number" || typeof w[1] !== "number") return [];
    const short = stacks.filter((s) => s.depthUm < w[1]).map((s) => s.name);
    if (!short.length) return [];
    const one = short.length === 1;
    const own = one ? "its" : "their";
    return [`The ${pyG(w[0])}–${pyG(w[1])} µm window reaches past ${one ? "1 stack" : `${short.length} stacks`} (${listed(short)}): ${own} area covers only ${own} own depth, so it is not comparable with deeper stacks.`];
  });
  return [...fixed, ...fullNote(windows, stacks.map((st) => st.depthUm))];
}

/** From a depth run's per-stack table, the full-depth window's warning when its stacks reach different depths. */
function fullSpreadWarning(table: Table): { summary: string; detail: string }[] {
  const at = table.columns.indexOf("window_covered_um_full");
  const spread = at < 0 ? null : depthSpread(table.rows.map((r) => (r[at] === null ? NaN : Number(r[at]))));
  return spread ? [{ summary: `The full-depth area spans ${spread} µm across stacks`, detail: "Each stack's full-depth area covers its own depth, so it is not comparable between stacks; compare a fixed window instead." }] : [];
}

/** From a depth run's per-stack table, each window some stacks did not reach (`window_complete_<window>` 0), with those
    stacks, and the full-depth window when its stacks reach different depths. */
export function windowReachWarnings(table: Table): { summary: string; detail: string }[] {
  const col = (name: string) => table.columns.indexOf(name);
  const [group, stack] = [col("group"), col("stack")];
  const fixed = table.columns.flatMap((c) => {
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
  return [...fixed, ...fullSpreadWarning(table)];
}
