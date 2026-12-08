// Experiment draft ⇄ batch manifest, per analysis. The server refuses unknown
// keys, so each analysis writes exactly the keys its driver reads.

import type { AnalysisId, Manifest, ManifestGroup } from "@/api/types";
import { type Condition, type Draft, type DraftStack, makeStack, newId, stackLabel } from "./model";
import { SERIES_COUNT } from "@/lib/color";
import { asFinite } from "@/lib/format";

export type ManifestKind = "domains" | "depth" | "viability";

export const MANIFEST_KINDS: ManifestKind[] = ["domains", "depth", "viability"];

export const isManifestKind = (k: AnalysisId): k is ManifestKind => (MANIFEST_KINDS as AnalysisId[]).includes(k);

/** Whether an analysis subtracts a blank and accepts extra fields. */
export const usesBlanks = (k: AnalysisId) => k === "domains" || k === "depth";
export const usesExtras = usesBlanks;

const DOMAIN_PARAMS = [
  "enrich",
  "n_sigma",
  "min_signal_fraction",
  "min_diameter_um",
  "background_sigma_um",
  "split_min_distance_um",
] as const;

/** Values the GUI does not show but each manifest carries. */
const FIXED: Record<ManifestKind, Record<string, unknown>> = {
  domains: { downsample_xy: 2, large_diameter_um: 50, figures: true },
  depth: { auc_windows_um: [[0, 100], [0, 200], "full"], signal_label: "Signal" },
  viability: { count_method: "all" },
};

/** Keys built from the settings form (never carried over from a loaded file). */
const FROM_SETTINGS: Record<ManifestKind, string[]> = {
  domains: ["channel", "surface", "params"],
  depth: ["channel", "surface", "n_surface", "reducer"],
  viability: ["live_channel", "dead_channel", "seg"],
};

type Settings = Record<string, unknown>;

const num = (v: unknown): number | undefined => asFinite(v) ?? undefined;
const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const defined = <T extends Record<string, unknown>>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function settingsPart(kind: ManifestKind, s: Settings, extras: Record<string, unknown>): Record<string, unknown> {
  if (kind === "domains") {
    const loaded = (extras.params && typeof extras.params === "object" ? extras.params : {}) as Settings;
    return defined({
      channel: num(s.channel),
      surface: str(s.surface),
      params: { ...loaded, ...defined(Object.fromEntries(DOMAIN_PARAMS.map((k) => [k, num(s[k])]))) },
    });
  }
  if (kind === "depth") {
    return defined({ channel: num(s.channel), surface: str(s.surface), n_surface: num(s.n_surface), reducer: str(s.reducer) });
  }
  return defined({
    live_channel: num(s.live_channel),
    dead_channel: num(s.dead_channel),
    seg: defined({ method: str(s.method), min_size: num(s.min_size) }),
  });
}

function group(kind: ManifestKind, c: Condition, colorHex: string): ManifestGroup {
  const stacks = c.stacks.map((st: DraftStack) =>
    kind === "viability"
      ? { label: stackLabel(c, st), path: st.path }
      : { label: stackLabel(c, st), path: st.path, role: st.role },
  );
  if (kind === "viability") return { name: c.name, stacks };
  const g: ManifestGroup = { name: c.name, color: colorHex, stacks };
  if (c.blanks.length === 1) g.background = c.blanks[0];
  else if (c.blanks.length > 1) g.background = [...c.blanks];
  return g;
}

export interface BuildInput {
  kind: ManifestKind;
  draft: Draft;
  settings: Settings;
  title: string;
  /** Hex colour of each series index (matplotlib reads hex, not CSS variables). */
  colors: string[];
  /** Keys a loaded manifest carried that the GUI does not edit; kept as they were. */
  extras?: Record<string, unknown>;
}

/** The manifest the batch driver reads for this draft. */
export function buildManifest({ kind, draft, settings, title, colors, extras = {} }: BuildInput): Manifest {
  const keep = Object.fromEntries(
    Object.entries(extras).filter(([k]) => k !== "groups" && k !== "title" && !FROM_SETTINGS[kind].includes(k)),
  );
  return {
    title,
    ...FIXED[kind],
    ...keep,
    ...settingsPart(kind, settings, extras),
    groups: draft.conditions.map((c) => group(kind, c, colors[c.color % colors.length] ?? "#a2abb5")),
  };
}

/** Keys only one batch driver reads. */
const ONLY: Record<ManifestKind, string[]> = {
  depth: ["auc_windows_um", "signal_label", "n_surface", "reducer", "fit_offset", "fit_r2_threshold", "parametric"],
  domains: ["params", "downsample_xy", "large_diameter_um", "figures"],
  viability: ["live_channel", "dead_channel", "seg", "count_method"],
};

/**
 * Which analysis a manifest belongs to, from the keys only that analysis reads;
 * null when its keys do not say (e.g. only groups), so the caller must ask the
 * server or the user rather than guess.
 */
export function detectKind(m: Manifest): ManifestKind | null {
  const has = (k: string) => k in m;
  const found = MANIFEST_KINDS.filter((kind) => ONLY[kind].some(has));
  if (found.length === 1) return found[0]!;
  if (found.length > 1) return null;
  // Domains read channel and surface; a depth manifest that sets them also sets one of its own keys.
  if (has("surface") && has("channel")) return "domains";
  return null;
}

export type KindResolution = { kind: ManifestKind } | { choices: ManifestKind[] };

/**
 * The analysis of a manifest: from its keys when they say, else the one kind the
 * server accepts it as, else the kinds the user must choose between.
 */
export async function resolveKind(m: Manifest, validate: (kind: ManifestKind, m: Manifest) => Promise<{ ok: boolean }>): Promise<KindResolution> {
  const known = detectKind(m);
  if (known) return { kind: known };
  const checks = await Promise.all(MANIFEST_KINDS.map((k) => validate(k, m).then((r) => r.ok, () => false)));
  const valid = MANIFEST_KINDS.filter((_, i) => checks[i]);
  if (valid.length === 1) return { kind: valid[0]! };
  return { choices: valid.length ? valid : [...MANIFEST_KINDS] };
}

export interface Loaded {
  kind: ManifestKind;
  draft: Draft;
  settings: Settings;
  title: string | null;
  extras: Record<string, unknown>;
}

/** A saved manifest back into a draft and its settings. Labels equal to the
    default "<condition> <stem>" stay default so renaming a condition updates them. */
export function loadManifest(m: Manifest, folder: string | null, kind: ManifestKind): Loaded {
  const settings: Settings = {};
  if (kind === "viability") {
    const seg = (m.seg ?? {}) as Settings;
    Object.assign(settings, defined({ live_channel: m.live_channel, dead_channel: m.dead_channel, method: seg.method, min_size: seg.min_size }));
  } else {
    Object.assign(settings, defined({ channel: m.channel, surface: m.surface }));
    if (kind === "depth") Object.assign(settings, defined({ n_surface: m.n_surface, reducer: m.reducer }));
    if (kind === "domains") {
      const p = (m.params ?? {}) as Settings;
      for (const k of DOMAIN_PARAMS) if (p[k] !== undefined) settings[k] = p[k];
    }
  }
  const extras = Object.fromEntries(Object.entries(m).filter(([k]) => k !== "groups" && k !== "title"));
  const conditions: Condition[] = (m.groups ?? []).map((g, i) => {
    const c: Condition = {
      id: newId("c"),
      name: String(g.name ?? ""),
      color: i % SERIES_COUNT,
      blanks: g.background === undefined ? [] : Array.isArray(g.background) ? [...g.background] : [g.background],
      stacks: [],
    };
    const stacks = (g.stacks ?? []).map((st) => {
      const s = { ...makeStack(String(st.path)), role: st.role === "aux" ? ("aux" as const) : ("primary" as const) };
      return { ...s, label: st.label === stackLabel(c, s) ? null : String(st.label) };
    });
    return { ...c, stacks };
  });
  return { kind, draft: { conditions, folder }, settings, title: typeof m.title === "string" ? m.title : null, extras };
}
