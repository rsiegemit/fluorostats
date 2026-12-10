// Facts a run records about its conditions (run_config.json): their order, which one
// is the control, and where each sample's stack lives.

import type { Run } from "@/api/types";
import type { ParentRun } from "@/features/commands/CommandDialog";
import { isObj } from "@/lib/record";
import { CONTROL_SERIES, figureSeriesHex, seriesHex } from "@/lib/color";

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
/** The control's default greys as Experiment writes them when the user keeps it: the paper grey (--fig-c-ctrl), the screen grey (--c-ctrl) runs wrote before, and the older one. */
const controlGreys = () => [seriesHex()[CONTROL_SERIES], figureSeriesHex()[CONTROL_SERIES], LEGACY_CONTROL_GREY];

/**
 * The colour the user chose for the control, when it is not the default grey; null
 * otherwise, and the control then takes the grey that suits the surface (screen or figure).
 */
export function controlColor(config: Config): string | null {
  const control = controlOf(config);
  const color = groupsOf(config).find((g) => g.name === control)?.color;
  return typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) && !controlGreys().includes(color.toLowerCase()) ? color : null;
}

/** The run a command started from one of its tables belongs to: its folder, control, condition order and a recoloured control, so a figure keeps the run's colours. */
export const parentRunOf = (run: Pick<Run, "path" | "config">): ParentRun => ({
  path: run.path,
  control: controlOf(run.config),
  order: conditionOrder(run.config),
  recolour: controlColor(run.config),
});

/** A stack file as its folder and name: "/d/ALMA 1.5%/dextran 2_2.oib" → "ALMA 1.5%/dextran 2_2". */
const shortStack = (path: string) =>
  path
    .split(/[\\/]/)
    .filter(Boolean)
    .slice(-2)
    .join("/")
    .replace(/\.[^./]+$/, "");

/**
 * What the run records about its stacks beyond the manifest (the job's `flagged` and
 * `left_out`), as sentences for the run's header and record: possible extra fields it
 * still counted as samples, and stacks the user left out.
 */
export function stackNotes(job: { flagged?: readonly string[]; left_out?: readonly string[] }): string[] {
  const flagged = job.flagged ?? [];
  const gone = job.left_out ?? [];
  const one = flagged.length === 1;
  return [
    ...(flagged.length ? [`${flagged.length} ${one ? "sample looked like an extra field but was counted as a sample" : "samples looked like extra fields but were counted as samples"}: ${flagged.join(", ")}.`] : []),
    ...(gone.length ? [`${gone.length} ${gone.length === 1 ? "stack was" : "stacks were"} left out: ${gone.map(shortStack).join(", ")}.`] : []),
  ];
}

/** The same notes as one-line warnings for the run's header, each with the stacks it names to disclose. */
export function stackWarnings(job: { flagged?: readonly string[]; left_out?: readonly string[] }): { summary: string; detail: string }[] {
  const flagged = job.flagged ?? [];
  const gone = job.left_out ?? [];
  const s = (n: number) => (n === 1 ? "" : "s");
  return [
    ...(flagged.length ? [{ summary: `${flagged.length} possible extra field${s(flagged.length)} counted as sample${s(flagged.length)}`, detail: flagged.join(", ") }] : []),
    ...(gone.length ? [{ summary: `${gone.length} stack${s(gone.length)} left out`, detail: gone.map(shortStack).join(", ") }] : []),
  ];
}

/** Each sample's stack file by its label, for "Open in Explore". */
export function stackPaths(config: Config): Map<string, string> {
  const stacks = groupsOf(config).flatMap((g) => (Array.isArray(g.stacks) ? g.stacks.filter(isObj) : []));
  return new Map(stacks.flatMap((st) => (typeof st.label === "string" && typeof st.path === "string" ? [[st.label, st.path] as const] : [])));
}
