// Preview results in a biologist's words: which numbers to show, labelled,
// formatted and explained. Keys are the batch drivers' own column names.

import type { DepthOut, Scalar } from "@/api/types";
import { fmtFold, fmtNumber, fmtPercent } from "@/lib/format";

export interface StatRow {
  key: string;
  label: string;
  value: string;
  unit?: string;
  hint?: string;
}

const asNum = (v: Scalar | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const count = (v: Scalar | undefined) => (asNum(v) === null ? "—" : fmtNumber(asNum(v), 0));
const percent = (v: Scalar | undefined) => fmtPercent(asNum(v)).replace(" %", "");

// ---------------------------------------------------------------- domains

/** The summary rows of a "Find rounded structures" preview. */
export function domainStats(summary: Record<string, Scalar>, largeDiameterUm: number): StatRow[] {
  const n = asNum(summary.n_domains);
  const whole = asNum(summary.n_domains_untruncated);
  return [
    {
      key: "n_domains",
      label: "Structures found",
      value: count(summary.n_domains),
      hint: n !== null && whole !== null ? `${fmtNumber(whole, 0)} lie fully inside the stack; the rest touch its edges, so their size is a lower bound.` : undefined,
    },
    { key: "n_domains_large", label: `Structures ≥ ${fmtNumber(largeDiameterUm)} µm`, value: count(summary.n_domains_large), hint: "Counted by equivalent-sphere diameter." },
    { key: "volume_fraction", label: "Share of gel volume", value: percent(summary.volume_fraction), unit: "%", hint: "Volume inside structures, as a share of the analysed gel volume." },
    {
      key: "median_eq_diameter_um",
      label: "Typical diameter",
      value: fmtNumber(asNum(summary.median_eq_diameter_um)),
      unit: "µm",
      hint: "Median equivalent-sphere diameter of the structures that lie fully inside the stack.",
    },
    { key: "median_sphericity", label: "Roundness", value: fmtNumber(asNum(summary.median_sphericity), 2), hint: "Median sphericity: 1 is a perfect sphere." },
    {
      key: "median_enrichment",
      label: "Brighter inside than outside",
      value: fmtFold(asNum(summary.median_enrichment)),
      hint: "Median of each structure's mean intensity divided by the gel just around it.",
    },
    {
      key: "domain_matrix_ratio",
      label: "Domain/matrix intensity ratio",
      value: fmtFold(asNum(summary.domain_matrix_ratio)),
      hint: "Mean intensity of all structures divided by the mean of all surrounding gel (blank subtracted).",
    },
    { key: "usable_depth_um", label: "Usable depth", value: fmtNumber(asNum(summary.usable_depth_um)), unit: "µm", hint: "Deepest slice with enough tracer signal to analyse." },
    {
      key: "nn_distance_um",
      label: "Nearest-neighbour spacing",
      value: fmtNumber(asNum(summary.nn_distance_um)),
      unit: "µm",
      hint: "Mean centre-to-centre distance to the closest other structure.",
    },
  ];
}

export interface Structure {
  label: number;
  diameter: number | null;
  depth: number | null;
  zUm: number | null;
  enrichment: number | null;
  sphericity: number | null;
  truncated: boolean;
}

/** The per-structure table rows the server sends, typed. */
export function toStructures(table: Record<string, Scalar>[]): Structure[] {
  return table.map((r) => ({
    label: asNum(r.label) ?? 0,
    diameter: asNum(r.eq_diameter_um),
    depth: asNum(r.depth_um),
    zUm: asNum(r.z_um),
    enrichment: asNum(r.enrichment),
    sphericity: asNum(r.sphericity),
    truncated: r.truncated === true,
  }));
}

export type StructureSortKey = "diameter" | "depth" | "enrichment" | "sphericity";

/** Sorted copy; missing values always go last. */
export function sortStructures(rows: Structure[], key: StructureSortKey, descending: boolean): Structure[] {
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    if (x === null && y === null) return a.label - b.label;
    if (x === null) return 1;
    if (y === null) return -1;
    return descending ? y - x : x - y;
  });
}

/** The z slice holding a structure's centre (domains keep the stack's z spacing). */
export function sliceOf(zUm: number | null, voxelZUm: number, nSlices: number): number | null {
  if (zUm === null || !(voxelZUm > 0)) return null;
  return Math.min(Math.max(Math.round(zUm / voxelZUm), 0), Math.max(nSlices - 1, 0));
}

// ---------------------------------------------------------------- quant3d

type Fmt = (v: Scalar | undefined) => string;
const QUANT3D: { key: string; label: string; fmt: Fmt; unit?: string; hint: string; skeleton?: boolean }[] = [
  { key: "volume_fraction", label: "Volume fraction", fmt: percent, unit: "%", hint: "Share of the stack's voxels counted as signal." },
  { key: "n_components", label: "Connected pieces", fmt: count, hint: "Separate connected objects (26-connectivity)." },
  { key: "largest_component_fraction", label: "Largest piece", fmt: percent, unit: "%", hint: "Share of all signal in the single largest connected object; near 100 % means one network." },
  { key: "euler_number", label: "Euler number", fmt: count, hint: "Topology: pieces minus loops plus cavities. Strongly negative means a highly looped network." },
  { key: "total_length_um", label: "Network length", fmt: (v) => fmtNumber(asNum(v ?? null)), unit: "µm", hint: "Total skeleton length.", skeleton: true },
  { key: "n_branches", label: "Branches", fmt: count, hint: "Skeleton branches.", skeleton: true },
  { key: "n_junction_nodes", label: "Junctions", fmt: count, hint: "Branch points where three or more branches meet (as AngioTool and AnalyzeSkeleton count them).", skeleton: true },
  { key: "n_junctions", label: "Junction-to-junction branches", fmt: count, hint: "Branches that connect two junctions.", skeleton: true },
  { key: "mean_branch_length_um", label: "Mean branch length", fmt: (v) => fmtNumber(asNum(v ?? null)), unit: "µm", hint: "Average skeleton branch length.", skeleton: true },
  { key: "coverage_tile_cv", label: "Coverage unevenness", fmt: (v) => fmtNumber(asNum(v ?? null), 2), hint: "Tile-to-tile coefficient of variation of coverage; 0 means evenly filled." },
  { key: "coverage_morans_i", label: "Coverage clustering", fmt: (v) => fmtNumber(asNum(v ?? null), 2), hint: "Moran's I of coverage: above 0 is patchy, near 0 is random, below 0 is evenly spread." },
];
/** Descriptive keys already shown elsewhere (status bar, methods) rather than as results. */
const QUANT3D_CONTEXT = new Set(["shape", "voxel_size_um", "voxel_size_source", "channel_used"]);

export interface Quant3DView {
  rows: StatRow[];
  skeleton: StatRow[];
  /** Keys this interface does not know yet, shown as they come. */
  other: StatRow[];
  channel: string | null;
}

/** Labelled quant3d metrics; skeleton rows only when the skeleton was measured. */
export function quant3dView(summary: Record<string, Scalar>): Quant3DView {
  const known = new Set(QUANT3D.map((q) => q.key));
  const present = QUANT3D.filter((q) => q.key in summary);
  const toRow = (q: (typeof QUANT3D)[number]): StatRow => ({ key: q.key, label: q.label, value: q.fmt(summary[q.key]), unit: q.unit, hint: q.hint });
  const skeletonMeasured = present.some((q) => q.skeleton && summary[q.key] !== null);
  const other = Object.entries(summary)
    .filter(([k]) => !known.has(k) && !QUANT3D_CONTEXT.has(k))
    .map(([k, v]) => ({ key: k, label: humanise(k), value: typeof v === "number" ? fmtNumber(v) : v === null ? "—" : String(v) }));
  return {
    rows: present.filter((q) => !q.skeleton).map(toRow),
    skeleton: skeletonMeasured ? present.filter((q) => q.skeleton).map(toRow) : [],
    other,
    channel: typeof summary.channel_used === "string" ? summary.channel_used : null,
  };
}

/** "mean_cluster_area_px" → "Mean cluster area (px)". */
export function humanise(key: string): string {
  const units: Record<string, string> = { um: "µm", um2: "µm²", um3: "µm³", mm3: "mm³", px: "px", pct: "%" };
  const parts = key.split("_");
  const last = parts[parts.length - 1] ?? "";
  const unit = units[last];
  const words = (unit ? parts.slice(0, -1) : parts).join(" ");
  const text = words.charAt(0).toUpperCase() + words.slice(1);
  return unit ? `${text} (${unit})` : text;
}

// ---------------------------------------------------------------- depth

/** "0_100um" → "0–100 µm", "full" → "Full depth". */
export function windowTitle(label: string): string {
  if (label === "full") return "Full depth";
  const m = /^(-?[\d.e+-]+)_(-?[\d.e+-]+)um$/.exec(label);
  return m ? `${fmtNumber(Number(m[1]))}–${fmtNumber(Number(m[2]))} µm` : label;
}

export interface AucRow extends StatRow {
  /** Set when the window reaches past the stack: what share of it was measured. */
  caveat?: string;
}

/** Normalised AUC per window, full depth last, with a caveat for windows longer than the stack. */
export function aucRows(auc: DepthOut["auc"]): AucRow[] {
  return Object.entries(auc)
    .sort(([a], [b]) => (a === "full" ? 1 : b === "full" ? -1 : 0))
    .map(([label, w]) => ({
      key: label,
      label: windowTitle(label),
      value: fmtNumber(w.normalized),
      unit: "µm",
      hint: "Area under the surface-normalised curve: depth-weighted dye amount, in µm of surface-equivalent signal.",
      caveat:
        label !== "full" && w.covered_um < w.width_um - 1e-9
          ? `The stack covers only ${fmtNumber(w.covered_um)} of these ${fmtNumber(w.width_um)} µm, so this area is not comparable with deeper stacks.`
          : undefined,
    }));
}

/** λ in words: the value when the fit holds, else why there is none. */
export function lambdaText(fit: DepthOut["fit"], r2Threshold = 0.85): { value: string | null; explanation: string } {
  if (fit.fit_ok && fit.lambda_um !== null) {
    return {
      value: fmtNumber(fit.lambda_um),
      explanation: `Depth over which the signal falls to 37 % (1/e). Exponential fit R² = ${fmtNumber(fit.r_squared, 3)}.`,
    };
  }
  if (fit.r_squared !== null) {
    return {
      value: null,
      explanation: `The profile does not fall like a single exponential (R² = ${fmtNumber(fit.r_squared, 3)}; at least ${fmtNumber(r2Threshold, 2)} is needed), so no penetration constant is reported. Use the AUC values instead.`,
    };
  }
  return {
    value: null,
    explanation: "The signal does not fall with depth, so no exponential can be fitted. This is usual when the dye has filled the whole gel; use the AUC values instead.",
  };
}

/** Surface facts when it was detected; null when depth starts at the first slice. */
export function surfaceRows(surface: DepthOut["surface"]): StatRow[] | null {
  if (surface.surface_mode !== "detect") return null;
  return [
    {
      key: "surface_offset_um",
      label: "Median surface depth in the stack",
      value: fmtNumber(surface.surface_offset_um),
      unit: "µm",
      hint: "How far below the first slice the gel surface lies, median over the field.",
    },
    {
      key: "surface_censored_fraction",
      label: "Field already inside the gel",
      value: percent(surface.surface_censored_fraction),
      unit: "%",
      hint: "Share of the field where the stack starts at or below the surface, so the true surface was not imaged there.",
    },
  ];
}

// ---------------------------------------------------------------- live readout

/** The AUC window "0–100 µm", the one the live readout shows. */
const NEAR_WINDOW = "0–100 µm";

/**
 * The few numbers pinned beside the image, so a moving setting shows its effect
 * at once. Without a result yet the same rows come back with "—".
 */
export function liveReadout(kind: "domains" | "quant3d" | "depth", out: { summary: Record<string, Scalar> } | DepthOut | null): StatRow[] {
  if (kind === "domains" || kind === "quant3d") {
    const s = out && "summary" in out ? out.summary : {};
    if (kind === "quant3d") {
      return [
        { key: "volume_fraction", label: "Volume fraction", value: percent(s.volume_fraction), unit: "%" },
        { key: "n_components", label: "Connected pieces", value: count(s.n_components) },
      ];
    }
    return [
      { key: "n_domains", label: "Structures found", value: count(s.n_domains) },
      { key: "volume_fraction", label: "Share of gel volume", value: percent(s.volume_fraction), unit: "%" },
      { key: "median_eq_diameter_um", label: "Typical diameter", value: fmtNumber(asNum(s.median_eq_diameter_um)), unit: "µm" },
      { key: "median_enrichment", label: "Inside vs outside", value: fmtFold(asNum(s.median_enrichment)), hint: "Median brightness of each structure relative to the gel just around it." },
    ];
  }
  const d = out && "fit" in out ? out : null;
  const near = d ? Object.entries(d.auc).find(([label]) => windowTitle(label) === NEAR_WINDOW)?.[1] : undefined;
  return [
    {
      key: "lambda",
      label: "Penetration λ",
      value: d?.fit.fit_ok ? fmtNumber(d.fit.lambda_um) : "—",
      unit: "µm",
      hint: d && !d.fit.fit_ok ? "The profile does not fall like a single exponential; use the area under the curve." : "Depth over which the signal falls to 37 %.",
    },
    { key: "auc_near", label: `AUC ${NEAR_WINDOW}`, value: fmtNumber(near?.normalized), unit: "µm", hint: "Area under the surface-normalised curve over the top 100 µm." },
  ];
}

/** Server and stack warnings, each once. */
export const uniqueWarnings = (...lists: (string[] | undefined)[]) => [...new Set(lists.flatMap((l) => l ?? []))];
