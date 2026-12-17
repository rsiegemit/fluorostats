// The one registry of what the interface knows per analysis, keyed by the
// catalog's id. Facts the server owns are not here: titles, settings and their
// defaults, whether an analysis takes a blank, previews live, or which metrics it
// tests come from the catalog (`GET /api/analyses`). This holds only how the
// interface shows things; what it sends is built from the catalog (lib/settingsRequest).

import { dataNoteSentences, measuredInPixels, pixelSizeSource, runUnits } from "./dataNotes";
import { inPixelWords, inSliceWords } from "./metrics";
import type { Analysis, AnalysisId, Param } from "@/api/types";
import { asFinite, fmtNumber, withoutAside } from "./format";
import { blankNamedSentence, depthSentences, domainsSentences, omnibusSentence, quantSentences, viabilitySentences, type Omnibus, type SentenceFn, type Tested } from "./methods";
import { leftOutSentence } from "./methodsLeftOut";
import { presetSentence } from "./methodsPreset";
import { sampleNoun } from "./sampleNoun";
import { spatialAgreementSentence } from "./methodsSpatial";
import { areaUnitSentence, scalesSentence } from "./methodsScales";
import { commandSentences, refusedSentence, type Refused } from "./methodsCommands";
import { isObj, planar, readRecord, withoutLeftOut, withoutSkipped, type SkippedFile } from "./record";

type Settings = Record<string, unknown>;

/** How the Summary reads a run's per-sample table: its condition and sample columns, and the measures it charts. */
export interface SummaryLayout {
  groupColumn: string;
  labelColumn: string;
  /** The order the Summary charts its measures in (per-window metrics expand to every window found): a hint only, the
      measures themselves are those the run tests (the catalog's, `usualMeasures`). */
  metrics: readonly string[];
  /** Measures the run writes and tests only when a setting asks for them, which the catalog names nowhere (a depth run's
      signal left at chosen depths). */
  switchedOn?: readonly string[];
}

/** The tables a run wrote, by what each holds; the names are the catalog's (`Analysis.outputs`), from the drivers. */
export interface SummaryFiles {
  /** The run's per-sample table. */
  perSample: string;
  /** Depth: the group mean ± SEM profile table. */
  profiles?: string;
  /** Depth: every stack's profile, one row per stack and depth. */
  stackProfiles?: string;
  /** The tests between conditions (contrasts.csv columns, or the quant commands' pvalues.csv). */
  comparisons: string;
  /** Each condition's mean and spread per measure, as the run summarised them. */
  groupSummary?: string;
  /** The Kruskal–Wallis test of each measure across all conditions, when the run wrote one (omnibus.csv). */
  omnibus?: string;
  /** The files the run could not measure (file, condition, error). */
  failures?: string;
  /** Domains: one row per structure. */
  perObject?: string;
  /** Domains: mean intensity inside structures and in the surrounding gel against depth. */
  partition?: string;
  /** Quant runs that counted objects: one row per object (objects.csv). */
  objects?: string;
  /** Viability with depth_profile: the group mean ± SEM against depth, and every stack's own. */
  depthProfiles?: string;
  stackDepthProfiles?: string;
}

export type SummarySpec = SummaryLayout & SummaryFiles;

/** The catalog's role for each file of `SummaryFiles` (the drivers' `OUTPUT_FILES` keys). */
const FILE_ROLES: Record<keyof SummaryFiles, string> = {
  perSample: "per_sample",
  comparisons: "comparisons",
  groupSummary: "group_summary",
  failures: "failures",
  omnibus: "omnibus",
  perObject: "per_object",
  partition: "partition",
  objects: "objects",
  profiles: "profiles",
  stackProfiles: "stack_profiles",
  depthProfiles: "depth_profiles",
  stackDepthProfiles: "stack_depth_profiles",
};

/** An analysis's Summary: its layout here, its files as the catalog names them; null until the catalog is read, or when it names no per-sample table. */
export function summarySpec(tool: AnalysisId, catalog: readonly Analysis[] | undefined): SummarySpec | null {
  const outputs = catalog?.find((a) => a.id === tool)?.outputs ?? {};
  const files: Partial<SummaryFiles> = Object.fromEntries(Object.entries(FILE_ROLES).flatMap(([key, role]) => (outputs[role] ? [[key, outputs[role]]] : [])));
  const { perSample, comparisons } = files;
  return perSample && comparisons ? { ...ANALYSES[tool].summary, ...files, perSample, comparisons } : null;
}

interface AnalysisUi {
  summary: SummaryLayout;
  /** The live readout's columns, pinned beside the image while settings move. */
  readout: readonly string[];
  /** What a preview overlay shows, from its request body and the analysis's settings form. */
  overlay?: (body: Settings, params: readonly Param[]) => string;
  /** The manifest's stacks take a role, so extra fields can be kept out of the means. */
  extras: boolean;
  /** The analysis as a run's name says it, in the catalog's case ("Bright regions", "Live/Dead viability"); absent: its catalog title. */
  noun?: string;
  /** The Methods sentences, from a run record (lib/methods.ts). */
  methods: SentenceFn;
}

/** A choice as the settings form names it, without its explanation: "Otsu (most images)" → "Otsu". */
function choiceName(params: readonly Param[], name: string, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const label = params.find((p) => p.name === name)?.choice_labels?.[value];
  return label ? withoutAside(label) : value;
}

function domainsOverlay(body: Settings): string {
  const params = isObj(body.params) ? body.params : {};
  const enrich = asFinite(params.enrich);
  const minDiameter = asFinite(params.min_diameter_um);
  const parts = [enrich !== null ? `${fmtNumber(enrich)}×` : null, minDiameter !== null ? `≥ ${fmtNumber(minDiameter)} µm` : null].filter(Boolean);
  return parts.length ? `Bright regions (${parts.join(", ")})` : "Bright regions";
}

function signalOverlay(body: Settings, params: readonly Param[]): string {
  const scale = asFinite(body.threshold_scale);
  const rule = [choiceName(params, "threshold", body.threshold), scale !== null && scale !== 1 ? `× ${fmtNumber(scale)}` : null].filter(Boolean).join(" ");
  return rule ? `Segmented signal (${rule})` : "Segmented signal";
}

/** The per-file columns of a quant run with Count objects (report.OBJECT_METRICS). */
const objectColumns = (dims: 2 | 3) => ["n_objects", `object_density_per_mm${dims}`, "median_eq_diameter_um"];

const folderSummary = (metrics: readonly string[]): SummaryLayout => ({
  groupColumn: "condition",
  labelColumn: "file",
  metrics,
});

export const ANALYSES: Record<AnalysisId, AnalysisUi> = {
  domains: {
    summary: {
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["density_per_mm3", "volume_fraction", "median_eq_diameter_um", "median_enrichment"],
    },
    readout: ["n_domains", "volume_fraction", "median_eq_diameter_um", "median_enrichment"],
    overlay: domainsOverlay,
    extras: true,
    noun: "Bright regions",
    methods: domainsSentences,
  },
  depth: {
    summary: {
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["auc_normalized", "lambda_um", "retention"],
      switchedOn: ["retention"],
    },
    readout: ["lambda_um", "auc_normalized"],
    extras: true,
    noun: "Dye penetration",
    methods: depthSentences,
  },
  viability: {
    summary: {
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["viability_area", "live_cov_frac", "dead_cov_frac", "live_density_permm2"],
    },
    readout: ["viability_area", "live_cov_frac", "live_density_permm2"],
    // short enough for the channel popover (r13 aes X14): the preview says it measures the maximum projection
    overlay: () => "Live and dead cells",
    // a stack on other stains is kept out of the statistics as an extra field (still measured and listed)
    extras: true,
    noun: "Live/Dead viability",
    methods: viabilitySentences,
  },
  quant3d: {
    // the object counts chart only for runs that counted objects (the columns are absent otherwise)
    summary: folderSummary(["volume_fraction", "n_components", "largest_component_fraction", "total_length_um", "coverage_tile_cv", ...objectColumns(3)]),
    readout: ["volume_fraction", "n_components"],
    overlay: signalOverlay,
    extras: false,
    methods: quantSentences(true),
  },
  quant2d: {
    summary: folderSummary(["area_fraction", "n_components", "mean_cluster_area_um2", "coverage_tile_cv", ...objectColumns(2)]),
    readout: ["area_fraction", "n_components"],
    overlay: signalOverlay,
    extras: false,
    methods: quantSentences(false),
  },
};

/** An area's column in the other unit: `mean_cluster_area_um2` ↔ `mean_cluster_area_px`. */
const twinOf = (column: string) => (column.endsWith("_um2") ? `${column.slice(0, -4)}_px` : column.endsWith("_px") ? `${column.slice(0, -3)}_um2` : column);

/**
 * The board's usual measures of an analysis: those its run tests (the catalog's `tested_metrics` and `secondary_metrics`,
 * an area by either unit's column) and those it writes only when switched on (`switchedOn`), in the layout's order
 * (`summary.metrics`) and then the catalog's. The layout's own list until the catalog is read.
 */
export function usualMeasures(tool: AnalysisId, analysis: Pick<Analysis, "tested_metrics" | "secondary_metrics" | "secondary_built_in"> | undefined): readonly string[] {
  const { metrics: hint, switchedOn = [] } = ANALYSES[tool].summary;
  if (!analysis) return hint;
  const tested = [...analysis.tested_metrics, ...(analysis.secondary_metrics ?? [])];
  const isTested = (m: string) => tested.includes(m) || tested.includes(twinOf(m));
  const kept = hint.filter((m) => isTested(m) || switchedOn.includes(m));
  // secondary measures a run switched on (counting objects, the opt-in analyses) lead the board by their setting
  // (`boardMetrics`), the rest are offered to add; built-in ones are always charted
  const always = [...analysis.tested_metrics, ...(analysis.secondary_built_in ? (analysis.secondary_metrics ?? []) : [])];
  return [...kept, ...always.filter((m) => !kept.includes(m) && !kept.includes(twinOf(m)))];
}

export const isAnalysisId =(t: unknown): t is AnalysisId => typeof t === "string" && Object.hasOwn(ANALYSES, t);

/**
 * The analysis whose per-sample table a side run (Compare groups, Agreement…) read, from
 * the table its record names; null for any other table. Its measures then keep that
 * analysis's names ("Share of material volume", not "Volume fraction").
 */
export function tableTool(config: Record<string, unknown> | null | undefined, catalog: readonly Analysis[] | undefined): AnalysisId | null {
  const read = config?.files_read;
  const table = (read && typeof read === "object" && "table" in read ? (read as { table?: unknown }).table : undefined) ?? config?.table;
  return typeof table === "string" ? toolOfTable(table, catalog) : null;
}

/** The analysis whose per-sample table `path` is, by the catalog's file names; null for any other table, or one two analyses write (per_file.csv). */
export function toolOfTable(path: string, catalog: readonly Analysis[] | undefined): AnalysisId | null {
  const name = path.split(/[\\/]/).pop();
  const ids = (catalog ?? []).filter((a) => isAnalysisId(a.id) && a.outputs?.per_sample === name).map((a) => a.id);
  return ids.length === 1 ? ids[0]! : null;
}

/** The record every run writes in its folder (`report.RUN_RECORD`): its settings, environment and inputs. */
export const RUN_RECORD = "run_config.json";

/** A Methods paragraph built only from what a run record (run_config.json, or the Analyze panel's equivalent) states,
    and the files the run could not measure (`skipped`, its failures.csv): those are never counted as measured,
    nor among their condition's samples. */
export function methodsParagraph(
  config: Record<string, unknown> | null | undefined,
  catalog?: readonly Analysis[],
  tested?: Tested | null,
  skipped: readonly SkippedFile[] = [],
  facts: RunFacts = {},
): string {
  // the files it could not measure: as its failures.csv names them, else as its record does (`failures`)
  const failed = skipped.length ? skipped : recordedFailures(config);
  // the stacks left out before the run are said as left out, never as blanks its --leave-out recorded (`withoutLeftOut`)
  const measured = withoutSkipped(withoutLeftOut(config, facts.leftOut), failed);
  const read = readRecord(measured, catalog);
  const r = read && { ...read, skipped: failed, leftOut: facts.leftOut ?? [], censored: facts.censored ?? null, fewestSlices: facts.fewestSlices ?? null, rejected: facts.rejected ?? null, counted: facts.conditions ?? [], countedFiles: facts.conditionFiles ?? [], channelsUsed: facts.channelsUsed ?? [] };
  if (!r || !isObj(measured)) return "";
  // a manifest run's settings are its resolved manifest; a folder run on an experiment's conditions records its
  // settings at the top level and only its conditions under `resolved` ({groups})
  const m = isObj(measured.resolved) ? { ...measured, ...measured.resolved } : measured;
  const sentences = isAnalysisId(r.tool) ? ANALYSES[r.tool].methods(r, m, catalog?.find((a) => a.id === r.tool), tested) : commandSentences(r, measured, (facts.refused ?? []).map((x) => x.metric));
  // a run of files that record no pixel size measured every length in pixels: its sentences say so, never µm
  // the omnibus test across every condition, when the run recorded one (an older run has no omnibus table: nothing said)
  // the spatial statistics compared with one another (the Summary's "Do the spatial statistics agree?"), when it measured them
  const spatial = spatialAgreementSentence(r, m, catalog?.find((a) => a.id === r.tool));
  const units = runUnits(config, !!catalog?.find((a) => a.id === r.tool)?.fits_windows);
  // a preset's values and where they were chosen stay in µm, as derived (r40 NL-C)
  const preset = presetSentence(m, catalog?.find((a) => a.id === r.tool));
  const analysis = [...sentences, scalesSentence(facts.imagedAt, m, r.tool === "quant3d"), r.tool === "quant2d" ? areaUnitSentence(facts.pixelSize, measuredInPixels(config), pixelSizeSource(config)) : "", facts.mixedChannels ?? "", omnibusSentence(facts.omnibus, isAnalysisId(r.tool) ? r.tool : null, catalog?.find((a) => a.id === r.tool)), refusedSentence(facts.refused ?? []), spatial].filter(Boolean).map((s) => (s === preset ? s : units === true ? inPixelWords(s) : units === "slices" ? inSliceWords(s) : s));
  // why each was left out: as the job says, else as the run's record does (`left_out_why`)
  const recordedWhy = isObj(config) && isObj(config.left_out_why) ? (config.left_out_why as Record<string, string>) : {};
  const notes = [leftOutSentence(r.leftOut, facts.leftOutWhy ?? recordedWhy, sampleNoun(catalog?.find((a) => a.id === r.tool), isObj(config) && planar(config)), r.samplePaths), ...dataNoteSentences(config), blankNamedSentence(r)];
  if (r.commit) notes.push(`Library source revision ${r.commit}.`);
  return [...analysis, ...notes].filter(Boolean).join(" ");
}

/** What a run's Methods says beyond its record: the stacks left out before it ran (the job's `left_out`), and how many
    of its stacks' λ lay beyond the depths sampled (right-censored; its per-stack table). */
export interface RunFacts {
  leftOut?: readonly string[];
  /** Why each of those was left out, by path (the job's `left_out_why`), for Methods to say. */
  leftOutWhy?: Readonly<Record<string, string>>;
  censored?: number | null;
  /** The fewest z slices of the measured stacks (its per-stack table's `n_slices`), for the slices a short stack normalised to. */
  fewestSlices?: number | null;
  /** How many measured stacks had no accepted λ fit, λ beyond the stack aside, of how many (its per-stack table). */
  rejected?: { n: number; of: number } | null;
  /** Each condition's n from the per-sample table (primary rows), for a run whose record does not list its conditions. */
  conditions?: readonly (readonly [string, number])[];
  /** Each condition's files, when the run counted a time-lapse's time points as samples (`conditions` then counts time points). */
  conditionFiles?: readonly (readonly [string, number])[];
  /** The channels a 2D or 3D run measured when it chose them itself, by name (its per-sample table's `channel_used`). */
  channelsUsed?: readonly string[];
  /** Conditions measured on different channels, in a sentence (`channelSets`), for Methods to say; "" when one channel. */
  mixedChannels?: string;
  /** The pixel sizes and z-steps the samples were imaged at when they differ (`imagedAtPhrase`), for Methods to say. */
  imagedAt?: string;
  /** The pixel size a 2D run's images record, or its range (`pixelSizePhrase`), for Methods to say with the area unit. */
  pixelSize?: string;
  /** The omnibus test across all conditions the run recorded (its omnibus.csv), for its Methods sentence. */
  omnibus?: Omnibus | null;
  /** The measures the run did not test, with why (a stats run's results: its trend.csv), for its Methods. */
  refused?: readonly Refused[];
}

/** The files a run records it could not measure (`failures`, beside its failures.csv). */
function recordedFailures(config: Record<string, unknown> | null | undefined): SkippedFile[] {
  const f = isObj(config) && Array.isArray(config.failures) ? config.failures : [];
  return f.flatMap((x) => (isObj(x) && typeof x.file === "string" ? [{ condition: typeof x.condition === "string" ? x.condition : "", file: x.file }] : []));
}
