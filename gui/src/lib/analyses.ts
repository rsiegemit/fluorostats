// The one registry of what the interface knows per analysis, keyed by the
// catalog's id. Facts the server owns are not here: titles, settings and their
// defaults, whether an analysis takes a blank, previews live, or which metrics it
// tests come from the catalog (`GET /api/analyses`). This holds only how the
// interface shows things; what it sends is built from the catalog (lib/settingsRequest).

import type { Analysis, AnalysisId, Param } from "@/api/types";
import { asFinite, fmtNumber } from "./format";
import { depthSentences, domainsSentences, fallbackSentence, quantSentences, viabilitySentences, type SentenceFn, type Tested } from "./methods";
import { isObj, readRecord } from "./record";

type Settings = Record<string, unknown>;

export interface SummarySpec {
  /** The run's per-sample table. */
  perSample: string;
  groupColumn: string;
  labelColumn: string;
  /** The columns the Summary charts (per-window metrics expand to every window found). */
  metrics: readonly string[];
  /** Depth: the group mean ± SEM profile table. */
  profiles?: string;
  /** Depth: every stack's profile, one row per stack and depth. */
  stackProfiles?: string;
  /** The tests between conditions (contrasts.csv columns, or the quant commands' pvalues.csv). */
  comparisons: string;
  /** Each condition's mean and spread per measure, as the run summarised them. */
  groupSummary?: string;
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

export interface AnalysisUi {
  summary: SummarySpec;
  /** The live readout's columns, pinned beside the image while settings move. */
  readout: readonly string[];
  /** What a preview overlay shows, from its request body and the analysis's settings form. */
  overlay?: (body: Settings, params: readonly Param[]) => string;
  /** The manifest's stacks take a role, so extra fields can be kept out of the means. */
  extras: boolean;
  /** The analysis as a lower-case noun in a run's name ("rounded structures"); absent: its catalog title, lower-cased. */
  noun?: string;
  /** The Methods sentences, from a run record (lib/methods.ts). */
  methods: SentenceFn;
}

/** A choice as the settings form names it, without its explanation: "Otsu (most stacks)" → "Otsu". */
function choiceName(params: readonly Param[], name: string, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const label = params.find((p) => p.name === name)?.choice_labels?.[value];
  return label ? label.replace(/\s*\(.*\)$/, "") : value;
}

function domainsOverlay(body: Settings): string {
  const params = isObj(body.params) ? body.params : {};
  const enrich = asFinite(params.enrich);
  const minDiameter = asFinite(params.min_diameter_um);
  const parts = [enrich !== null ? `${fmtNumber(enrich)}×` : null, minDiameter !== null ? `≥ ${fmtNumber(minDiameter)} µm` : null].filter(Boolean);
  return parts.length ? `Rounded structures (${parts.join(", ")})` : "Rounded structures";
}

function signalOverlay(body: Settings, params: readonly Param[]): string {
  const scale = asFinite(body.threshold_scale);
  const rule = [choiceName(params, "threshold", body.threshold), scale !== null && scale !== 1 ? `× ${fmtNumber(scale)}` : null].filter(Boolean).join(" ");
  return rule ? `Segmented signal (${rule})` : "Segmented signal";
}

/** The per-file columns of a quant run with Count objects (report.OBJECT_METRICS). */
const objectColumns = (dims: 2 | 3) => ["n_objects", `object_density_per_mm${dims}`, "median_eq_diameter_um"];

const folderSummary = (metrics: readonly string[]): SummarySpec => ({
  perSample: "per_file.csv",
  groupColumn: "condition",
  labelColumn: "file",
  metrics,
  comparisons: "plots/pvalues.csv",
  groupSummary: "per_condition.csv",
  failures: "failures.csv",
  objects: "objects.csv",
});

export const ANALYSES: Record<AnalysisId, AnalysisUi> = {
  domains: {
    summary: {
      perSample: "domains_per_stack.csv",
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["density_per_mm3", "volume_fraction", "median_eq_diameter_um", "median_enrichment"],
      comparisons: "contrasts.csv",
      groupSummary: "domains_group_summary.csv",
      perObject: "domains_per_domain.csv",
      partition: "domains_depth_partition.csv",
    },
    readout: ["n_domains", "volume_fraction", "median_eq_diameter_um", "median_enrichment"],
    overlay: domainsOverlay,
    extras: true,
    noun: "rounded structures",
    methods: domainsSentences,
  },
  depth: {
    summary: {
      perSample: "auc_per_stack.csv",
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["auc_normalized", "auc_absolute", "lambda_um"],
      profiles: "group_depth_summary.csv",
      stackProfiles: "depth_profiles_long.csv",
      comparisons: "contrasts.csv",
    },
    readout: ["lambda_um", "auc_normalized"],
    extras: true,
    noun: "dye penetration",
    methods: depthSentences,
  },
  viability: {
    summary: {
      perSample: "viability_per_stack.csv",
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["viability_area", "live_cov_frac", "live_density_permm2"],
      comparisons: "contrasts.csv",
      groupSummary: "viability_group_summary.csv",
      depthProfiles: "viability_depth_group.csv",
      stackDepthProfiles: "viability_depth_per_stack.csv",
    },
    readout: ["viability_area", "live_cov_frac", "live_density_permm2"],
    overlay: () => "Live and dead cells (maximum projection)",
    extras: false,
    noun: "live/dead",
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

export const isAnalysisId = (t: unknown): t is AnalysisId => typeof t === "string" && Object.hasOwn(ANALYSES, t);

/**
 * The analysis whose per-sample table a side run (Compare groups, Agreement…) read, from
 * the table its record names; null for any other table. Its measures then keep that
 * analysis's names ("Share of gel volume", not "Volume fraction").
 */
export function tableTool(config: Record<string, unknown> | null | undefined): AnalysisId | null {
  const read = config?.files_read;
  const table = (read && typeof read === "object" && "table" in read ? (read as { table?: unknown }).table : undefined) ?? config?.table;
  if (typeof table !== "string") return null;
  const name = table.split(/[\\/]/).pop();
  return (Object.keys(ANALYSES) as AnalysisId[]).find((id) => ANALYSES[id].summary.perSample === name) ?? null;
}

/** A Methods paragraph built only from what a run record (run_config.json, or the Analyze panel's equivalent) states. */
export function methodsParagraph(config: Record<string, unknown> | null | undefined, catalog?: readonly Analysis[], tested?: Tested | null): string {
  const r = readRecord(config, catalog);
  if (!r || !isObj(config)) return "";
  const m = isObj(config.resolved) ? config.resolved : config;
  const sentences = isAnalysisId(r.tool) ? ANALYSES[r.tool].methods(r, m, catalog?.find((a) => a.id === r.tool), tested) : [fallbackSentence(r)];
  if (r.commit) sentences.push(`Library source revision ${r.commit}.`);
  return sentences.filter(Boolean).join(" ");
}
