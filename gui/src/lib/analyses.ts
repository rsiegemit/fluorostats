// The one registry of what the interface knows per analysis, keyed by the
// catalog's id. Facts the server owns are not here: titles, settings and their
// defaults, whether an analysis takes a blank, previews live, or which metrics it
// tests come from the catalog (`GET /api/analyses`). This holds only how the
// interface shows and sends things.

import type { Analysis, AnalysisId, Param } from "@/api/types";
import { asFinite, fmtNumber } from "./format";
import { depthSentences, domainsSentences, fallbackSentence, quantSentences, viabilitySentences, type SentenceFn, type Tested } from "./methods";
import { isObj, readRecord } from "./record";

type Settings = Record<string, unknown>;

/** How the Summary reads a run's per-sample table: its condition and sample columns, and the measures it charts. */
export interface SummaryLayout {
  groupColumn: string;
  labelColumn: string;
  /** The columns the Summary charts (per-window metrics expand to every window found). */
  metrics: readonly string[];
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

export interface AnalysisUi {
  summary: SummaryLayout;
  /** The live readout's columns, pinned beside the image while settings move. */
  readout: readonly string[];
  /** Settings → the preview request's fields besides path and blank (src/fluorostats/gui/preview.py models). */
  previewBody?: (s: Settings) => Settings;
  /** What a preview overlay shows, from its request body and the analysis's settings form. */
  overlay?: (body: Settings, params: readonly Param[]) => string;
  /** Settings → the keys its batch manifest carries (manifest analyses). */
  manifest?: (s: Settings) => Settings;
  /** The manifest keys `manifest` writes, which a loaded file's values never override. */
  manifestKeys?: readonly string[];
  /** A loaded manifest → the settings form's values (the inverse of `manifest`). */
  loadSettings?: (m: Settings) => Settings;
  /** The manifest's stacks take a role, so extra fields can be kept out of the means. */
  extras: boolean;
  /** The analysis as a lower-case noun in a run's name ("rounded structures"); absent: its catalog title, lower-cased. */
  noun?: string;
  /** The Methods sentences, from a run record (lib/methods.ts). */
  methods: SentenceFn;
}

/** The domains segmentation settings, nested under `params` in DomainsIn and the manifest. */
export const DOMAIN_PARAMS = ["enrich", "n_sigma", "min_signal_fraction", "min_diameter_um", "background_sigma_um", "split_min_distance_um", "smooth_sigma_um"] as const;
/** The domains settings at the top of DomainsIn and the manifest. */
const DOMAIN_TOP = ["channel", "surface", "downsample_xy", "large_diameter_um"];

const isSet = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean" || (typeof v === "string" && v !== "") || Array.isArray(v);

/** The named settings that have a value (unset ones are left to the server's defaults). */
const pick = (s: Settings, names: readonly string[]): Settings => Object.fromEntries(names.filter((n) => isSet(s[n])).map((n) => [n, s[n]]));

const domainsPreview = (s: Settings): Settings => ({ ...pick(s, DOMAIN_TOP), params: pick(s, DOMAIN_PARAMS) });
/** The manifest also says whether to draw figures (a run's choice, not the preview's). */
const domainsSettings = (s: Settings): Settings => ({ ...domainsPreview(s), ...pick(s, ["figures"]) });
/** The depth settings DepthIn takes; the manifest adds the figure label and the requested parametric tests. */
const DEPTH_PREVIEW = ["channel", "surface", "n_surface", "reducer", "auc_windows_um", "fit_offset", "fit_r2_threshold"];
const DEPTH_KEYS = [...DEPTH_PREVIEW, "signal_label", "parametric"];
const depthSettings = (s: Settings): Settings => pick(s, DEPTH_KEYS);
/** DepthIn calls the AUC windows `windows`. */
const depthPreview = (s: Settings): Settings => {
  const { auc_windows_um: windows, ...rest } = pick(s, DEPTH_PREVIEW);
  return windows === undefined ? rest : { ...rest, windows };
};
const VIABILITY_SEG = ["method", "min_size", "threshold_scale", "opening"];
const VIABILITY_TOP = ["live_channel", "dead_channel", "count_method"];
/** The form's "off" is the manifest's null (left out, so the driver's default applies). */
const attenuation = (s: Settings): Settings =>
  typeof s.attenuation_correction === "string" && s.attenuation_correction !== "off" ? { attenuation_correction: s.attenuation_correction } : {};
/** The viability depth settings a manifest carries: the per-depth tables when asked, and the attenuation correction. */
const viabilityDepth = (s: Settings): Settings => ({ ...(s.depth_profile === true && { depth_profile: true }), ...attenuation(s) });
const viabilityDepthLoad = (m: Settings): Settings => ({
  ...present(m, ["depth_profile"]),
  ...(m.attenuation_correction !== undefined && { attenuation_correction: m.attenuation_correction ?? "off" }),
});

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

/** The values a loaded manifest sets, of the named keys. */
const present = (m: Settings, names: readonly string[]): Settings =>
  Object.fromEntries(names.filter((n) => m[n] !== undefined).map((n) => [n, m[n]]));

const QUANT3D_BODY = ["channel", "threshold", "threshold_scale", "min_size", "sigma", "bg_radius", "opening", "prune", "min_branch_length"];
/** Quant2DIn's fields (the overlay and plot switches are the run's alone). */
const QUANT2D_BODY = ["channel", "threshold", "threshold_scale", "min_size", "sigma", "bg_radius", "auto_crop", "count_objects", "split_min_distance_um"];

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
    previewBody: domainsPreview,
    overlay: domainsOverlay,
    manifest: domainsSettings,
    manifestKeys: [...DOMAIN_TOP, "figures", "params"],
    loadSettings: (m) => ({ ...present(m, [...DOMAIN_TOP, "figures"]), ...present(isObj(m.params) ? m.params : {}, DOMAIN_PARAMS) }),
    extras: true,
    noun: "rounded structures",
    methods: domainsSentences,
  },
  depth: {
    summary: {
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["auc_normalized", "auc_absolute", "lambda_um"],
    },
    readout: ["lambda_um", "auc_normalized"],
    previewBody: depthPreview,
    manifest: depthSettings,
    manifestKeys: DEPTH_KEYS,
    loadSettings: (m) => present(m, DEPTH_KEYS),
    extras: true,
    noun: "dye penetration",
    methods: depthSentences,
  },
  viability: {
    summary: {
      groupColumn: "group",
      labelColumn: "stack",
      metrics: ["viability_area", "live_cov_frac", "live_density_permm2"],
    },
    readout: ["viability_area", "live_cov_frac", "live_density_permm2"],
    // the per-depth tables are the run's alone; the attenuation correction changes what the preview measures too
    previewBody: (s) => ({ ...pick(s, [...VIABILITY_TOP, ...VIABILITY_SEG]), ...attenuation(s) }),
    overlay: () => "Live and dead cells (maximum projection)",
    manifest: (s) => ({ ...pick(s, VIABILITY_TOP), seg: pick(s, VIABILITY_SEG), ...viabilityDepth(s) }),
    manifestKeys: [...VIABILITY_TOP, "seg", "depth_profile", "attenuation_correction"],
    loadSettings: (m) => ({ ...present(m, VIABILITY_TOP), ...present(isObj(m.seg) ? m.seg : {}, VIABILITY_SEG), ...viabilityDepthLoad(m) }),
    extras: false,
    noun: "live/dead",
    methods: viabilitySentences,
  },
  quant3d: {
    // the object counts chart only for runs that counted objects (the columns are absent otherwise)
    summary: folderSummary(["volume_fraction", "n_components", "largest_component_fraction", "total_length_um", "coverage_tile_cv", ...objectColumns(3)]),
    readout: ["volume_fraction", "n_components"],
    // The catalog's no_skeleton switch is already inverted: on means measure.
    previewBody: (s) => ({ ...pick(s, QUANT3D_BODY), ...(typeof s.no_skeleton === "boolean" && { measure_skeleton: s.no_skeleton }) }),
    overlay: signalOverlay,
    extras: false,
    methods: quantSentences(true),
  },
  quant2d: {
    summary: folderSummary(["area_fraction", "n_components", "mean_cluster_area_um2", "coverage_tile_cv", ...objectColumns(2)]),
    readout: ["area_fraction", "n_components"],
    previewBody: (s) => pick(s, QUANT2D_BODY),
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

/** A Methods paragraph built only from what a run record (run_config.json, or the Analyze panel's equivalent) states. */
export function methodsParagraph(config: Record<string, unknown> | null | undefined, catalog?: readonly Analysis[], tested?: Tested | null): string {
  const r = readRecord(config, catalog);
  if (!r || !isObj(config)) return "";
  const m = isObj(config.resolved) ? config.resolved : config;
  const sentences = isAnalysisId(r.tool) ? ANALYSES[r.tool].methods(r, m, catalog?.find((a) => a.id === r.tool), tested) : [fallbackSentence(r)];
  if (r.commit) sentences.push(`Library source revision ${r.commit}.`);
  return sentences.filter(Boolean).join(" ");
}
