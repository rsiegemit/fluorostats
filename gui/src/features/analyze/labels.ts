// Preview results in a biologist's words: which numbers to show, labelled,
// formatted and explained by the metric dictionary (lib/metrics.ts). Keys are
// the batch drivers' own column names.

import type { AnalysisId, DepthOut, PreviewOut, Scalar } from "@/api/types";
import { ANALYSES } from "@/lib/analyses";
import { FULL_WINDOW, pyG } from "@/lib/windows";
import { channelUsed } from "@/lib/channelName";
import { inInterfaceWords } from "@/lib/flagWords";
import { asFinite, fmtNumber, fmtPercent, fmtSig, MISSING, r2Text } from "@/lib/format";
import { humanise, metricInfo, metricValue, shownUnits, twinShownInstead, type MetricInfo } from "@/lib/metrics";

export interface StatRow {
  key: string;
  label: string;
  value: string;
  unit?: string;
  hint?: string;
  /** Why a value is not measured, as a sentence said under it (a λ fit that was not accepted, structures all cut by an edge). */
  reason?: string;
  /** Why a measured value should not be trusted on this stack, said under it (bright peaks counted in noise). */
  caution?: string;
}

/** The summaries taken over the structures fully inside the stack only (their size and shape). */
const WHOLE_ONLY = new Set(["median_eq_diameter_um", "median_sphericity", "median_elongation"]);

/** Why a domains summary has no value, when the preview shows it: structures found, but every one cut by an
    edge of a field narrower than they are (an anisotropic or cropped stack), so none has a size to take. */
function domainReason(column: string, summary: Record<string, Scalar>): string | undefined {
  const cut = WHOLE_ONLY.has(column) && asFinite(summary[column]) === null && (asFinite(summary.n_domains) ?? 0) > 0 && asFinite(summary.n_domains_untruncated) === 0;
  return cut ? "Every structure touches an edge." : undefined;
}

/** A value and its unit as a row or tile shows them: a fold's "×" set as a unit, like "%" and "µm". */
function rowValue(info: MetricInfo, value: Scalar | undefined): { value: string; unit?: string } {
  const v = metricValue(info, value);
  return info.format === "fold" && v.value.endsWith("×") ? { value: v.value.slice(0, -1), unit: "×" } : v;
}

/** A summary column as a result row, in the metric dictionary's words. */
function statRow(column: string, value: Scalar | undefined, analysis: AnalysisId): StatRow {
  const info = metricInfo(column, analysis);
  return { key: column, label: info.label, ...rowValue(info, value), hint: info.help };
}

// ---------------------------------------------------------------- domains

const DOMAIN_STATS = [
  "n_domains",
  "n_domains_large",
  "volume_fraction",
  "median_eq_diameter_um",
  "median_sphericity",
  // the pooled ratio (domain_matrix_ratio) is left to the run's tables: two "Brightness inside vs outside" here read as one
  "median_enrichment",
  "usable_depth_um",
  "nn_distance_um",
] as const;

/** The summary rows of a "Bright regions in a material" preview. */
export function domainStats(summary: Record<string, Scalar>): StatRow[] {
  const whole = asFinite(summary.n_domains_untruncated);
  const large = asFinite(summary.large_diameter_um);
  return DOMAIN_STATS.map((column) => {
    const row = statRow(column, summary[column], "domains");
    if (column === "n_domains" && asFinite(summary.n_domains) !== null && whole !== null) {
      return { ...row, hint: `${fmtNumber(whole, 0)} lie fully inside the stack; the rest touch its edges, so their size is a lower bound.` };
    }
    if (column === "n_domains_large" && large !== null) return { ...row, label: `Structures ≥ ${fmtNumber(large)} ${shownUnits("µm")}` };
    const reason = domainReason(column, summary);
    return reason ? { ...row, reason } : row;
  });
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
    label: asFinite(r.label) ?? 0,
    diameter: asFinite(r.eq_diameter_um),
    depth: asFinite(r.depth_um),
    zUm: asFinite(r.z_um),
    enrichment: asFinite(r.enrichment),
    sphericity: asFinite(r.sphericity),
    truncated: r.truncated === true,
  }));
}

/** Every structure as a point of diameter (x) against depth (y), for the inspector's chart. */
export function structurePoints(rows: readonly Structure[]): { name: string; series: number; points: { x: number; y: number; label: string }[] }[] {
  const points = rows.flatMap((r) => (r.diameter !== null && r.depth !== null ? [{ x: r.diameter, y: r.depth, label: `Structure ${r.label}` }] : []));
  return [{ name: "Structures", series: 0, points }];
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

/** The quant3d columns shown, in order; skeleton ones only when the skeleton was measured. */
const QUANT3D: { key: string; skeleton?: boolean }[] = [
  { key: "volume_fraction" },
  { key: "n_components" },
  { key: "largest_component_fraction" },
  { key: "euler_number" },
  { key: "total_length_um", skeleton: true },
  { key: "n_branches", skeleton: true },
  { key: "n_junction_nodes", skeleton: true },
  { key: "n_junctions", skeleton: true },
  { key: "mean_branch_length_um", skeleton: true },
  { key: "coverage_tile_cv" },
  { key: "coverage_morans_i" },
  // with Count objects (the run's per-file object columns)
  { key: "n_objects" },
  { key: "object_density_per_mm3" },
  { key: "median_eq_diameter_um" },
];
/** Descriptive keys already shown elsewhere (status bar, methods) rather than as results. */
const QUANT3D_CONTEXT = new Set(["shape", "voxel_size_um", "voxel_size_source", "channel_used"]);

interface Quant3DView {
  rows: StatRow[];
  skeleton: StatRow[];
  /** Keys this interface does not know yet, shown as they come. */
  other: StatRow[];
  channel: string | null;
}

/** A volume fraction above this, cut into more pieces than `DIFFUSE_PIECES`, is diffuse signal, not a network. */
const DIFFUSE_FRACTION = 0.25;
const DIFFUSE_PIECES = 1000;

/** The caution for a 3D preview that measured diffuse signal as a network (most voxels signal, in thousands of pieces), or null. */
export function diffuseCaution(summary: Record<string, Scalar>): string | null {
  const fraction = Number(summary.volume_fraction);
  const pieces = Number(summary.n_components);
  if (!(fraction > DIFFUSE_FRACTION && pieces > DIFFUSE_PIECES)) return null;
  return "This looks like diffuse signal, not a network: most of the stack is signal, in thousands of pieces. If a dye fills the sample, try Dye penetration with depth.";
}

/** Labelled quant3d metrics; skeleton rows only when the skeleton was measured. */
export function quant3dView(summary: Record<string, Scalar>): Quant3DView {
  const known = new Set(QUANT3D.map((q) => q.key));
  const present = QUANT3D.filter((q) => q.key in summary);
  const toRow = (q: (typeof QUANT3D)[number]): StatRow => statRow(q.key, summary[q.key], "quant3d");
  const skeletonMeasured = present.some((q) => q.skeleton && summary[q.key] !== null);
  const other = Object.entries(summary)
    .filter(([k]) => !known.has(k) && !QUANT3D_CONTEXT.has(k))
    .map(([k, v]) => ({ key: k, label: humanise(k), value: typeof v === "number" ? fmtNumber(v) : v === null ? MISSING : String(v) }));
  return {
    rows: present.filter((q) => !q.skeleton).map(toRow),
    skeleton: skeletonMeasured ? present.filter((q) => q.skeleton).map(toRow) : [],
    other,
    channel: channelUsed(summary.channel_used),
  };
}

// ---------------------------------------------------------------- depth

interface AucRow extends StatRow {
  /** Set when the window reaches past the stack: what share of it was measured. */
  caveat?: string;
}

/** Normalised AUC per window, full depth last, titled by the server, with a caveat for windows longer than the stack. */
export function aucRows(out: Pick<DepthOut, "auc" | "windows">): AucRow[] {
  const info = metricInfo("auc_normalized", "depth");
  return [...out.windows]
    .sort((a, b) => (a.label === FULL_WINDOW ? 1 : b.label === FULL_WINDOW ? -1 : 0))
    .flatMap(({ label, title }) => {
      const w = out.auc[label];
      if (!w) return [];
      return [
        {
          key: label,
          // in pixels for a stack that records no pixel size (`shownUnits`), as every unit is
          label: shownUnits(title.charAt(0).toUpperCase() + title.slice(1)),
          // the digits of the live readout over it and the tables, one rule (`metricValue`): "90.0" beside "161", never "90"
          value: metricValue(info, w.normalized).value,
          unit: shownUnits("µm"),
          hint: info.help,
          caveat:
            label !== FULL_WINDOW && w.covered_um < w.width_um - 1e-9
              ? `The stack covers only ${fmtNumber(w.covered_um)} of these ${fmtNumber(w.width_um)} ${shownUnits("µm")}, so this area is not comparable with deeper stacks.`
              : undefined,
        },
      ];
    });
}

/** λ in words: the value when the fit holds (as the readout over it gives it: r15 walk-6 L5), else why there is none. */
export function lambdaText(fit: DepthOut["fit"], r2Threshold: number): { value: string | null; explanation: string } {
  if (fit.fit_ok && fit.lambda_um !== null) {
    return {
      value: statRow("lambda_um", fit.lambda_um, "depth").value,
      explanation: `Depth over which the signal falls to 37 % (1/e). Exponential fit R² = ${r2Text(fit.r_squared)}.`,
    };
  }
  // out of the depths sampled: censored, as the run's board says, never a poor fit
  if (fit.censored === "above") {
    const bound = fit.bound_um != null ? `${fmtSig(fit.bound_um)} ${shownUnits("µm")}` : "the stack's depth";
    return {
      value: null,
      explanation: `λ lies beyond the depths sampled (> ${bound}, right-censored): the signal barely falls over the stack, so λ is longer than that, not missing. Compare the AUC, which is not censored.`,
    };
  }
  if (fit.censored === "below") {
    const bound = fit.bound_um != null ? `${fmtNumber(fit.bound_um)} ${shownUnits("µm")}` : "a z-step";
    return {
      value: null,
      explanation: `λ is shorter than a z-step (< ${bound}), so the slices cannot resolve it. Use the AUC values instead.`,
    };
  }
  if (fit.r_squared !== null) {
    return {
      value: null,
      explanation: `The profile does not fall like a single exponential (R² = ${r2Text(fit.r_squared)}; at least ${fmtNumber(r2Threshold, 2)} is needed), so no penetration constant is reported. Use the AUC values instead.`,
    };
  }
  return {
    value: null,
    explanation: "The signal does not fall with depth, so no exponential can be fitted. This is usual when the signal is even through the depth imaged; use the AUC values instead.",
  };
}

const percent = (v: number | null) => fmtPercent(v).replace(" %", "");

/** Why a detected surface's profile has a slice fewer than the stack below it (`surface_registered_profile`'s
    `skip_surface_slice`): said beside the surface facts, never a slice gone without a word (r14 walk-6 L4). */
export const SURFACE_SLICE_NOTE =
  "The slice the surface lies in is left out, as it is partly outside the sample: depth 0 is the first slice wholly inside it, so the profile has one slice fewer than the stack holds below its surface.";

/** Surface facts when it was detected; null when depth starts at the first slice. */
export function surfaceRows(surface: DepthOut["surface"]): StatRow[] | null {
  if (surface.surface_mode !== "detect") return null;
  return [
    {
      key: "surface_offset_um",
      label: "Median surface depth in the stack",
      value: fmtNumber(surface.surface_offset_um),
      unit: shownUnits("µm"),
      hint: "How far below the first slice the sample surface lies, median over the field.",
    },
    {
      key: "surface_censored_fraction",
      // never "already inside the sample" beside the surface's own slice left out as partly outside it (r15 walk-6 L4)
      label: metricInfo("surface_censored_fraction", "depth").label,
      value: percent(surface.surface_censored_fraction),
      unit: "%",
      hint: "Share of the field where the surface lies in or above the first slice, so its true position was not imaged there.",
    },
  ];
}

// ---------------------------------------------------------------- 2D coverage, viability

/** The live-channel signal-to-noise below which the run counts blobs, not peaks (`viability.LOW_SNR`): noise alone reads about 3. */
const PEAKS_LOW_SNR = 3;
/** Bright peaks per blob above which a peak count is taken to be counting noise, not cells. */
const PEAKS_PER_BLOB = 5;

/** Why a Live/Dead stack's bright-peak count of `role` ("live", "dead") cannot be trusted: the live channel near its
    noise, or many times more peaks than blobs; null when neither. */
function peakCaution(summary: Record<string, Scalar>, role: "live" | "dead"): string | null {
  const snr = asFinite(summary.regime_snr);
  if (snr !== null && snr < PEAKS_LOW_SNR) return `Unreliable here: the signal stands only ${fmtNumber(snr, 1)} above the noise.`;
  const peaks = asFinite(summary[`n_${role}_maxima`]);
  const blobs = asFinite(summary[`n_${role}_cc`]);
  if (peaks === null || blobs === null || blobs <= 0 || peaks <= PEAKS_PER_BLOB * blobs) return null;
  return `Unreliable here: ${fmtNumber(peaks / blobs, 0)}× more peaks than ${role} cells found as blobs, so noise is likely counted.`;
}

/** The caution each bright-peak readout of a Live/Dead preview carries (viability from peaks: either channel's). */
function peakCautions(summary: Record<string, Scalar>): Record<string, string> {
  const live = peakCaution(summary, "live");
  const dead = peakCaution(summary, "dead");
  const either = dead ?? live;
  return { ...(live ? { n_live_maxima: live } : {}), ...(dead ? { n_dead_maxima: dead } : {}), ...(either ? { viability_maxima: either } : {}) };
}

/** A preview's measurements the metric dictionary names, in the order the run writes them (records and text left out);
    bright-peak counts (of whichever analysis writes them) carry a caution where peaks are counting noise. */
export function measuredRows(summary: Record<string, Scalar>, analysis: AnalysisId): StatRow[] {
  const cautions = peakCautions(summary);
  return Object.entries(summary)
    .filter(([k, v]) => {
      const info = metricInfo(k, analysis);
      // an unknown column has no help; an area in pixels and in µm² is one measure, shown once (`twinShownInstead`)
      return typeof v === "number" && !info.bookkeeping && info.help !== "" && !twinShownInstead(k, Object.keys(summary));
    })
    .map(([k, v]) => (cautions[k] ? { ...statRow(k, v, analysis), caution: cautions[k] } : statRow(k, v, analysis)));
}

// ---------------------------------------------------------------- live readout

/** A depth preview as the per-stack columns a run writes: λ where the fit holds, AUC per window. */
function depthColumns(out: DepthOut): Record<string, Scalar> {
  const columns: Record<string, Scalar> = { lambda_um: out.fit.fit_ok ? out.fit.lambda_um : null };
  for (const w of out.windows) columns[`auc_normalized_${w.label}`] = out.auc[w.label]?.normalized ?? null;
  return columns;
}

/**
 * The few numbers pinned beside the image (the registry's `readout`), so a moving
 * setting shows its effect at once. A per-window metric shows the first window the
 * preview computed. Without a result yet the same rows come back with "—".
 */
/** The size limit's note a 2D or 3D preview carries (`PreviewOut.size_limit`, `cli_measure._note_size_limit`'s fields): its
    pixels, the share it removed, and the limit given in µm; none when it removed little. */
export type SizeLimitNote = { min_size_px: number; removed: number; size_um3?: number; size_um2?: number };

/** The size limit that removed most of what the threshold found, said beside the readout's numbers by the run's own rule
    (its `size_limit` note; review r1b M1: 0 % and 0 pieces with no word of why): the limit as given (µm³, µm², or pixels) and
    the share it removed, with the setting to lower. */
export function sizeLimitSaid(note: SizeLimitNote, volume: boolean): string {
  const limit = note.size_um3 !== undefined ? `${pyG(note.size_um3)} ${shownUnits("µm³")}` : note.size_um2 !== undefined ? `${pyG(note.size_um2)} ${shownUnits("µm²")}` : `${note.min_size_px} ${volume ? "voxels" : "px"}`;
  const share = note.removed >= 0.995 ? "Everything the threshold found was" : `${Math.round(note.removed * 100)} % of what the threshold found was`;
  return `${share} smaller than the size limit (${limit}) and was removed: lower “Ignore specks smaller than” if those are the cells.`;
}

export function liveReadout(kind: AnalysisId, out: PreviewOut | DepthOut | null): StatRow[] {
  const depth = out && "profile" in out ? out : null;
  const values = depth ? depthColumns(depth) : (out && "summary" in out ? out.summary : {});
  const first = depth?.windows[0];
  const flat = depth ? constantText(depth.constant) : null;
  const said = typeof values.reason === "string" && values.reason.trim() ? sentenceOf(values.reason.trim()) : null;
  return ANALYSES[kind].readout.map((column) => {
    const info = metricInfo(column, kind);
    // a stack of one value: no number is measured, and each row says why, never an area of a flat line
    if (flat) return { key: column, label: info.perWindow && first ? `${info.label}, ${shownUnits(first.title)}` : info.label, value: MISSING, reason: flat, hint: info.help };
    // λ beyond the depths sampled is right-censored, not missing: its bound, never "Not measured"
    if (column === "lambda_um" && depth?.fit.censored === "above") {
      const bound = depth.fit.bound_um;
      return { key: column, label: info.label, value: bound != null ? `> ${fmtSig(bound)}` : "> stack depth", ...(bound != null && info.unit ? { unit: info.unit } : {}), hint: info.help };
    }
    if (!info.perWindow) {
      const row = statRow(column, values[column], kind);
      const domain = domainReason(column, values);
      if (domain) return { ...row, reason: domain };
      // λ not measured says why (cells U2: a cell stack, a flat profile), from the server's words
      const reason = column === "lambda_um" && depth && (!depth.fit.fit_ok || row.value === MISSING) ? depth.fit.reason : undefined;
      if (reason) return { ...row, reason: sentenceOf(reason) };
      // a number the stack gave none for: the analysis's own reason for the stack (no structure in the usable depth)
      return row.value === MISSING && said ? { ...row, reason: said } : row;
    }
    const value = first ? values[`${column}_${first.label}`] : null;
    return { key: column, label: first ? `${info.label}, ${shownUnits(first.title)}` : info.label, ...rowValue(info, value), hint: info.help };
  });
}

/** A server's reason as a sentence: capitalised, ending in a full stop. */
const sentenceOf = (reason: string) => `${reason.charAt(0).toUpperCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? "" : "."}`;

/** Why nothing is measured on a stack whose every voxel holds one value, or null when it holds more. */
export const constantText = (constant: number | null | undefined): string | null =>
  constant === null || constant === undefined ? null : `Every voxel holds ${fmtNumber(constant)}, so there is no signal to measure.`;

/** Result rows other than the readout's: the numbers pinned above are not listed again below. */
export const besideReadout = (kind: AnalysisId, rows: StatRow[]): StatRow[] => rows.filter((r) => !ANALYSES[kind].readout.includes(r.key));

// viability.resolve_channels' warning: "no channel name identifies the live channel among ['DAPI', 'Alexa Fluor 647']; using channel 0 by position. …"
const BY_POSITION = /^no channel name identifies the (live|dead) channel among \[(.*)\]; using channel (\d+) by position\b/;

/** The Live/Dead role a library warning says was taken by position, and the channel (index) taken; null for any other warning. */
export function byPositionOf(w: string): { role: "live" | "dead"; index: number } | null {
  const m = BY_POSITION.exec(w);
  return m ? { role: m[1] as "live" | "dead", index: Number(m[3]) } : null;
}

/** The caveat beside the readout when the preview took its live or dead channel by position (no name said which), or null. */
export function positionCaveat(warnings: readonly string[] | undefined): string | null {
  const roles = [...new Set((warnings ?? []).flatMap((w) => byPositionOf(w)?.role ?? []))];
  if (!roles.length) return null;
  const which = roles.length > 1 ? "live and dead channels were" : `${roles[0]} channel was`;
  return `These numbers assume the ${which} taken by position: no channel name said which. Check them under Settings.`;
}

// depth_batch's note on a blank's dark slices: "blank X.oib: left out 1 of its 55 slices whose mean is zero or below (0 mid-stack, 1 at the end)."
const DARK_BLANK_SLICES = /^blank (.+): left out (\d+) of its (\d+) slices whose mean is zero or below \((\d+) mid-stack, (\d+) at the end\)\.?$/;

/** A library warning in the app's words: a Live/Dead channel taken by position names the dye it took and the setting
    that fixes it, not the manifest key; a depth window past the stack says what the run records, not a column name.
    Any other warning is kept as it is. */
export function plainWarning(w: string): string {
  const m = BY_POSITION.exec(w);
  // depth_batch's blank-slice note reads like a log line: a sentence, the blank named as a file
  const dark = DARK_BLANK_SLICES.exec(w);
  if (dark) {
    const [, names, n, of, mid, end] = dark;
    const where = [Number(mid) ? `${mid} mid-stack` : "", Number(end) ? `${end} at its end` : ""].filter(Boolean).join(", ");
    return `${n} of the ${of} slices of the blank ${names} ${n === "1" ? "averages" : "average"} zero or below${where ? ` (${where})` : ""}, so ${n === "1" ? "it is" : "they are"} left out of the background subtracted.`;
  }
  // depth_batch's window warning and the loader's calibration warning point at code names: say what they mean instead
  if (!m)
    return inInterfaceWords(
      w
        .replace(/\s*\(see window_covered_um\)/, ", and the run records how much of each window every stack covers")
        .replace(/\bCheck voxel_size_um\b/, "Check the pixel size the microscope saved with the file"),
    );
  const [, role, list, index] = m;
  // Python's list repr: each name in single quotes, or double quotes when it holds one ("Hoechst's")
  const names = [...list!.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1] ?? x[2] ?? "");
  // the channel by its number, as the settings name it ("Channel 1"), with the name the file gives it ("C1"), if any
  const taken = `channel ${Number(index) + 1}${names[Number(index)] ? `, named “${names[Number(index)]}”` : ""}`;
  const shown = names.some(Boolean) ? `No channel name shows a ${role} dye (${names.join(", ")})` : "The stack names no channels";
  return `${shown}, so the ${role} channel was taken by position: ${taken}. It may be the wrong stain: choose the ${role} channel in the settings if it is.`;
}

/** Server and stack warnings, each once, in the app's words (`plainWarning`). */
export const uniqueWarnings = (...lists: (string[] | undefined)[]) => [...new Set(lists.flatMap((l) => l ?? []).map(plainWarning))];
