// The depth analysis's area-under-the-curve windows in the GUI, fitted to the stacks at hand: the
// catalog's windows when every one lies within the shallowest stack, else windows taken from its
// depth, so a 0-200 µm window is never reported for stacks 144 µm deep (where it would be the
// same integral as 0-144 µm under another name). The command line's defaults are not changed.

import type { StackMeta } from "@/api/types";
import type { SettingValues } from "@/components";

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
