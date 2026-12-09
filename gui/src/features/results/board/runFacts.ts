// Facts a run records about its conditions (run_config.json): their order, which one
// is the control, and where each sample's stack lives.

import type { Run } from "@/api/types";
import { CONTROL_SERIES, seriesHex } from "@/lib/color";
import { isObj } from "@/lib/record";

type Config = Run["config"];

/** The conditions as the run resolved them (resolved.groups, else the manifest's). */
function groupsOf(config: Config): Record<string, unknown>[] {
  const from = (o: unknown) => (isObj(o) && Array.isArray(o.groups) ? o.groups.filter(isObj) : []);
  const resolved = from(config?.resolved);
  return resolved.length ? resolved : from(config?.manifest);
}

/** Condition names in manifest order, so each condition keeps its colour everywhere. */
export const conditionOrder = (config: Config): string[] => groupsOf(config).flatMap((g) => (typeof g.name === "string" && g.name ? [g.name] : []));

/**
 * The control condition the run names, if any: a `control` naming it (in the manifest or
 * as resolved), or a condition marked `control: true`. Null when the run names none, and
 * every condition then keeps its colour by order.
 */
export function controlOf(config: Config): string | null {
  for (const o of [config?.resolved, config?.manifest]) if (isObj(o) && typeof o.control === "string" && o.control) return o.control;
  const marked = groupsOf(config).find((g) => g.control === true);
  return typeof marked?.name === "string" ? marked.name : null;
}

/** The control's grey as Experiment wrote it before 2026-12, when --c-ctrl was darker. */
const LEGACY_CONTROL_GREY = "#a39e95"; // token-exempt: a value old run files hold
/** The control's default grey as Experiment writes it when the user keeps it (--c-ctrl), now and before. */
const controlGreys = () => [seriesHex()[CONTROL_SERIES], LEGACY_CONTROL_GREY];

/**
 * The colour the user chose for the control, when it is not the default grey; null
 * otherwise, and the control then takes the grey that suits the surface (screen or figure).
 */
export function controlColor(config: Config): string | null {
  const control = controlOf(config);
  const color = groupsOf(config).find((g) => g.name === control)?.color;
  return typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) && !controlGreys().includes(color.toLowerCase()) ? color : null;
}

/** Each sample's stack file by its label, for "Open in Explore". */
export function stackPaths(config: Config): Map<string, string> {
  const stacks = groupsOf(config).flatMap((g) => (Array.isArray(g.stacks) ? g.stacks.filter(isObj) : []));
  return new Map(stacks.flatMap((st) => (typeof st.label === "string" && typeof st.path === "string" ? [[st.label, st.path] as const] : [])));
}
