// The one registry of what the interface knows per analysis, keyed by the
// catalog's id. Facts the server owns are not here: titles, settings and their
// defaults, whether an analysis takes a blank, previews live, or which metrics it
// tests come from the catalog (`GET /api/analyses`). This holds only how the
// interface shows and sends things.

import type { Analysis, AnalysisId, Param } from "@/api/types";
import { asFinite, fmtNumber } from "./format";
import { depthSentences, domainsSentences, fallbackSentence, quantSentences, viabilitySentences, type SentenceFn } from "./methods";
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
}

export interface AnalysisUi {
  summary: SummarySpec;
  /** The live readout's columns, pinned beside the image while settings move. */
  readout: readonly string[];
  /** Settings → the preview request's fields besides path and blank (src/fluorostats/gui/preview.py models). */
  previewBody?: (s: Settings) => Settings;
  /** Settings the server would refuse, in words that say how to fix them. */
  problems?: (s: Settings) => string[];
  /** What a preview overlay shows, from its request body and the analysis's settings form. */
  overlay?: (body: Settings, params: readonly Param[]) => string;
  /** Settings → the keys its batch manifest carries (manifest analyses). */
  manifest?: (s: Settings) => Settings;
  /** The manifest's stacks take a role, so extra fields can be kept out of the means. */
  extras: boolean;
  /** The Methods sentences, from a run record (lib/methods.ts). */
  methods: SentenceFn;
}

/** The domains segmentation settings, nested under `params` in DomainsIn and the manifest. */
export const DOMAIN_PARAMS = ["enrich", "n_sigma", "min_signal_fraction", "min_diameter_um", "background_sigma_um", "split_min_distance_um"] as const;

const isSet = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean" || (typeof v === "string" && v !== "");

/** The named settings that have a value (unset ones are left to the server's defaults). */
const pick = (s: Settings, names: readonly string[]): Settings => Object.fromEntries(names.filter((n) => isSet(s[n])).map((n) => [n, s[n]]));

const domainsSettings = (s: Settings): Settings => ({ ...pick(s, ["channel", "surface"]), params: pick(s, DOMAIN_PARAMS) });
const depthSettings = (s: Settings): Settings => pick(s, ["channel", "surface", "n_surface", "reducer"]);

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

const depthProblems = (s: Settings) =>
  s.surface === "detect" && s.reducer !== undefined && s.reducer !== "mean"
    ? ["Automatic surface detection works with the mean slice average only. Set Slice average to mean, or Gel surface to First slice."]
    : [];

const QUANT3D_BODY = ["channel", "threshold", "threshold_scale", "min_size", "sigma", "bg_radius", "opening", "prune", "min_branch_length"];

const folderSummary = (metrics: readonly string[]): SummarySpec => ({ perSample: "per_file.csv", groupColumn: "condition", labelColumn: "file", metrics });

export const ANALYSES: Record<AnalysisId, AnalysisUi> = {
  domains: {
    summary: {
      perSample: "domains_per_stack.csv",
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["density_per_mm3", "volume_fraction", "median_eq_diameter_um", "median_enrichment"],
    },
    readout: ["n_domains", "volume_fraction", "median_eq_diameter_um", "median_enrichment"],
    previewBody: domainsSettings,
    overlay: domainsOverlay,
    manifest: domainsSettings,
    extras: true,
    methods: domainsSentences,
  },
  depth: {
    summary: { perSample: "auc_per_stack.csv", groupColumn: "group", labelColumn: "stack", metrics: ["auc_normalized", "lambda_um"], profiles: "group_depth_summary.csv" },
    readout: ["lambda_um", "auc_normalized"],
    previewBody: depthSettings,
    problems: depthProblems,
    manifest: depthSettings,
    extras: true,
    methods: depthSentences,
  },
  viability: {
    summary: { perSample: "viability_per_stack.csv", groupColumn: "group", labelColumn: "stack", metrics: ["viability_area", "live_cov_frac", "live_density_permm2"] },
    readout: [],
    manifest: (s) => ({ ...pick(s, ["live_channel", "dead_channel"]), seg: pick(s, ["method", "min_size"]) }),
    extras: false,
    methods: viabilitySentences,
  },
  quant3d: {
    summary: folderSummary(["volume_fraction", "n_components", "largest_component_fraction", "total_length_um", "coverage_tile_cv"]),
    readout: ["volume_fraction", "n_components"],
    // The catalog's no_skeleton switch is already inverted: on means measure.
    previewBody: (s) => ({ ...pick(s, QUANT3D_BODY), ...(typeof s.no_skeleton === "boolean" && { measure_skeleton: s.no_skeleton }) }),
    overlay: signalOverlay,
    extras: false,
    methods: quantSentences(true),
  },
  quant2d: {
    summary: folderSummary(["area_fraction", "n_components", "mean_cluster_area_um2", "coverage_tile_cv"]),
    readout: [],
    extras: false,
    methods: quantSentences(false),
  },
};

export const isAnalysisId = (t: unknown): t is AnalysisId => typeof t === "string" && Object.hasOwn(ANALYSES, t);

/** A Methods paragraph built only from what a run record (run_config.json, or the Analyze panel's equivalent) states. */
export function methodsParagraph(config: Record<string, unknown> | null | undefined, catalog?: readonly Analysis[]): string {
  const r = readRecord(config, catalog);
  if (!r || !isObj(config)) return "";
  const m = isObj(config.resolved) ? config.resolved : config;
  const sentences = isAnalysisId(r.tool) ? ANALYSES[r.tool].methods(r, m, catalog?.find((a) => a.id === r.tool)) : [fallbackSentence(r)];
  if (r.commit) sentences.push(`Library source revision ${r.commit}.`);
  return sentences.filter(Boolean).join(" ");
}
