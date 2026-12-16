// The depth analysis's area-under-the-curve windows in the GUI: what they reach and say. They are fitted to the stacks at
// hand by the engine's rule (`fit_defaults`, served as `api.fit`, the command line's too), so a default 0-200 µm window
// is never reported for stacks 144 µm deep. Windows the user set are kept as set, and Experiment and the run's header
// say which stacks they reach past.

import type { StackMeta, Table } from "@/api/types";
import type { SettingValues } from "@/components";
import { SAME_DEPTH_RULE, depthsAlike } from "@/lib/sameDepth";
import { pyG, windowTitle } from "./windows";
import { sig3, listed as listWords } from "./format";

/** The setting that holds the windows. */
export const WINDOWS = "auc_windows_um";

/** How deep a stack's profile reaches below its first slice, in µm: (slices − 1) × z step. */
export const stackDepthUm = (m: Pick<StackMeta, "shape" | "voxel_size_um">) => Math.max(0, m.shape[1] - 1) * m.voxel_size_um[0];

/**
 * Explore's line on windows fitted to a folder's shallowest stack (`depthUm`): which windows, that depth, and that
 * Experiment fits them to its own stacks; null when the fit (`fit`, the engine's fit of the catalog's windows
 * `catalog`) changed nothing, `values` hold windows that are not the fit (the user's own), or the depth is unknown.
 */
export function fittedWindowsNote(catalog: unknown, fit: unknown, values: SettingValues, depthUm: number | null): string | null {
  const windows = values[WINDOWS];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (depthUm === null || same(fit, catalog) || !same(windows, fit) || !Array.isArray(fit)) return null;
  const ranges = fit.filter((w): w is number[] => Array.isArray(w)).map((w) => `${pyG(w[0]!)}–${pyG(w[1]!)}`);
  const said = listWords(ranges);
  return `The AUC windows (${said} µm) fit the shallowest stack in this folder, ${pyG(depthUm)} µm deep; Experiment fits them to the shallowest stack it runs on.`;
}

/** A stack by name, how deep it reaches and its z-step (NaN or absent when unknown). */
interface StackDepth {
  name: string;
  depthUm: number;
  zStepUm?: number;
}

/** The most stacks named in a sentence; the rest are counted. */
const NAMED = 3;

const listed = (stacks: readonly string[]) => (stacks.length > NAMED ? `${stacks.slice(0, NAMED).join(", ")} and ${stacks.length - NAMED} more` : stacks.join(", "));

/** The range of the stacks' depths to three figures ("139–475", never "475.2" beside "475": r13 aes X3) when they are not one depth by the run's rule (at most one z-step or
    1 % apart, `depthsAlike`, as the engine's `depth_contrasts.same_depth`), else null. Each stack is [depth, z-step]. */
function depthSpread(stacks: readonly (readonly [number, number])[]): string | null {
  const finite = stacks.filter(([d]) => Number.isFinite(d));
  if (!finite.length || depthsAlike(finite)) return null;
  const depths = finite.map(([d]) => d);
  return depthSpanText(Math.min(...depths), Math.max(...depths));
}

/** A span of stack depths to three figures, "475–499": the board's and Methods' one form (r14 corr L-c). */
export const depthSpanText = (shallowest: number, deepest: number) => `${pyG(sig3(shallowest))}–${pyG(sig3(deepest))}`;

/** The sentence on a full-depth window over stacks of different depths, or none. */
function fullNote(windows: readonly unknown[], stacks: readonly (readonly [number, number])[]): string[] {
  const spread = windows.includes("full") ? depthSpread(stacks) : null;
  // never "not comparable between stacks": the run compares full-depth areas between stacks of one depth (r13 corr L9)
  return spread ? [`The full-depth area spans ${spread} µm across stacks: each covers its own depth, so full-depth areas are compared only between stacks that reach one depth (${SAME_DEPTH_RULE}); a fixed window compares them all.`] : [];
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
  return [...fixed, ...fullNote(windows, stacks.map((st) => [st.depthUm, st.zStepUm ?? Number.NaN] as const))];
}

/** From a depth run's per-stack table, the full-depth window's warning when its stacks reach different depths. */
function fullSpreadWarning(table: Table): { summary: string; detail: string }[] {
  const [at, role, z] = ["window_covered_um_full", "role", "voxel_z_um"].map((c) => table.columns.indexOf(c)) as [number, number, number];
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? Number.NaN : Number(v));
  // the samples only, as the run's tests: an extra field's depth is never compared
  const rows = table.rows.filter((r) => role < 0 || r[role] !== "aux");
  const spread = at < 0 ? null : depthSpread(rows.map((r) => [num(r[at]), z < 0 ? Number.NaN : num(r[z])] as const));
  return spread ? [{ summary: `The full-depth area spans ${spread} µm across stacks`, detail: `Each stack's full-depth area covers its own depth, and a deeper stack sums more: full-depth values are compared only between stacks that reach one depth (${SAME_DEPTH_RULE}), never across all conditions at once; compare a fixed window instead.` }] : [];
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
