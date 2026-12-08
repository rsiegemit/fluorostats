// The methods sentence: the current settings, written the way a paper states them.

import type { Analysis, Param } from "@/api/types";
import type { SettingValues } from "@/components";
import { fmtNumber } from "@/lib/format";
import { DOMAINS_DOWNSAMPLE_XY, LARGE_DIAMETER_UM } from "./requests";

export interface MethodsContext {
  /** Channel name for an index (the open stack's names). */
  channelName: (index: number) => string | undefined;
  /** File name of the blank stack, or null for none. */
  blankName: string | null;
  /** fluorostats version, when known. */
  version: string | null;
}

const n = (v: unknown, digits?: number) => (typeof v === "number" ? fmtNumber(v, digits) : String(v));
const software = (ctx: MethodsContext) => `FluoroStats${ctx.version ? ` ${ctx.version}` : ""}`;

function channel(v: unknown, ctx: MethodsContext, automatic: string): string {
  if (typeof v !== "number") return automatic;
  const name = ctx.channelName(v);
  return name ? `channel ${v} (${name})` : `channel ${v}`;
}

function blankClause(ctx: MethodsContext): string {
  return ctx.blankName ? `after subtracting a blank (no-dye) stack (${ctx.blankName})` : "without blank subtraction";
}

const surfaceClause = (v: unknown) => (v === "detect" ? "with the gel surface detected automatically in each image column" : "taking the first slice as the gel surface");

function domains(v: SettingValues, ctx: MethodsContext): string {
  return (
    `Tracer-enriched domains were segmented in ${software(ctx)} on ${channel(v.channel, ctx, "channel 0")} ${blankClause(ctx)}, ${surfaceClause(v.surface)}, ` +
    `on a grid pooled ${DOMAINS_DOWNSAMPLE_XY}× in x and y. Regions at least ${n(v.enrich)}× brighter than the local matrix and ${n(v.n_sigma)} σ above its noise, ` +
    `with an equivalent diameter of at least ${n(v.min_diameter_um)} µm, were counted as domains, analysing depths where the tracer reached at least ` +
    `${n(typeof v.min_signal_fraction === "number" ? v.min_signal_fraction * 100 : v.min_signal_fraction)} % of its peak ` +
    `(local matrix scale ${n(v.background_sigma_um)} µm; touching domains split at ${n(v.split_min_distance_um)} µm). ` +
    `Domains of ${LARGE_DIAMETER_UM} µm or more were counted as large; enrichment is the mean intensity inside each domain divided by that of a matrix shell around it.`
  );
}

function depth(v: SettingValues, ctx: MethodsContext): string {
  return (
    `Depth profiles were computed in ${software(ctx)} as the ${v.reducer === "median" ? "median" : "mean"} intensity of each slice of ${channel(v.channel, ctx, "channel 0")} ` +
    `${blankClause(ctx)}, ${surfaceClause(v.surface)}, and normalised to the mean of the top ${n(v.n_surface, 0)} slices. ` +
    `The area under the normalised curve was integrated over 0–100 µm, 0–200 µm and the full stack depth, and a penetration constant λ was fitted ` +
    `as I(z) = I₀·exp(−z/λ) to the background-subtracted profile (fits with R² below 0.85 are not reported).`
  );
}

function label(params: Param[], name: string, value: unknown): string {
  const p = params.find((q) => q.name === name);
  if (!p) return String(value);
  if (p.kind === "choice") return (p.choice_labels?.[String(value)] ?? String(value)).replace(/\s*\(.*\)$/, "").toLowerCase();
  return String(value);
}

function quant3d(v: SettingValues, params: Param[], ctx: MethodsContext): string {
  const steps = [`smoothed with a Gaussian filter (σ = ${n(v.sigma)} px)`];
  if (typeof v.bg_radius === "number" && v.bg_radius > 0) steps.push(`corrected for uneven background (rolling radius ${n(v.bg_radius, 0)} px)`);
  steps.push(`thresholded with the ${label(params, "threshold", v.threshold)} method scaled by ${n(v.threshold_scale)}`);
  if (v.opening && v.opening !== "none") steps.push(`cleaned by a ${v.opening === "ball" ? "3D" : "per-slice"} morphological opening`);
  steps.push(`and objects smaller than ${n(v.min_size, 0)} voxels were removed`);
  const measured = ["volume fraction", "connectivity"];
  if (v.no_skeleton) measured.push(`network skeleton${v.prune ? ` (spurs shorter than ${n(v.min_branch_length)} µm pruned)` : ""}`);
  measured.push("coverage uniformity (tile-to-tile CV and Moran's I)");
  const list = `${measured.slice(0, -1).join(", ")} and ${measured[measured.length - 1]}`;
  return (
    `In ${software(ctx)}, ${channel(v.channel, ctx, "the green (or F-actin) channel")} was ${steps.join(", ")}. ` +
    `${list.charAt(0).toUpperCase()}${list.slice(1)} were measured in 3D.`
  );
}

function generic(a: Analysis, v: SettingValues, ctx: MethodsContext): string {
  const settings = a.params
    .filter((p) => !["no_overlays", "no_plots", "condition_from"].includes(p.name))
    .map((p) => {
      const value = v[p.name];
      const shown =
        p.kind === "channel"
          ? channel(value, ctx, "detected automatically")
          : p.kind === "boolean"
            ? value
              ? "on"
              : "off"
            : p.kind === "choice"
              ? label(a.params, p.name, value)
              : `${n(value)}${p.unit ? ` ${p.unit}` : ""}`;
      return `${p.label.toLowerCase()} ${shown}`;
    });
  return `${a.title} was measured in ${software(ctx)} with ${settings.join("; ")}.`;
}

/** One methods paragraph for the analysis as currently set. */
export function methodsSentence(a: Analysis, values: SettingValues, ctx: MethodsContext): string {
  if (a.id === "domains") return domains(values, ctx);
  if (a.id === "depth") return depth(values, ctx);
  if (a.id === "quant3d") return quant3d(values, a.params, ctx);
  return generic(a, values, ctx);
}
