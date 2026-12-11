// Experiment draft ⇄ batch manifest, per analysis. The server refuses unknown
// keys, so each analysis writes exactly the keys its driver reads: which keys a
// manifest and its groups accept comes from the catalog (the drivers' own lists),
// what the interface writes for each analysis from the registry (lib/analyses).

import { type Analysis, type AnalysisId, type Manifest, type ManifestGroup, ROLE } from "@/api/types";
import { type Condition, type Draft, type DraftStack, makeStack, newId, sharedStems, stackLabel } from "./model";
import { ANALYSES } from "@/lib/analyses";
import { loadSettings, manifestKeys, manifestPart } from "@/lib/settingsRequest";
import { CONDITION_COLOURS, CONTROL_SERIES, figureHexOf } from "@/lib/color";
import { colorAt } from "./stackEdits";

export type ManifestKind = "domains" | "depth" | "viability";

export const MANIFEST_KINDS: ManifestKind[] = ["domains", "depth", "viability"];

export const isManifestKind = (k: AnalysisId): k is ManifestKind => (MANIFEST_KINDS as AnalysisId[]).includes(k);

/** Folder analyses that can also run on an experiment's conditions (quant --conditions, jobs.GROUPED_KINDS). */
const GROUPED_KINDS: readonly AnalysisId[] = ["quant3d", "quant2d"];

export const isGroupedKind = (k: AnalysisId) => GROUPED_KINDS.includes(k);

/** A folder analysis's conditions from the experiment (`--conditions`): each condition with its
    measured stacks (not the files `leaveOut` names), then its extra fields as `role: "aux"` (the run
    records them and does not measure them, `cli_paths.condition_groups`), its paper colour and
    whether it is the control; a condition left with no sample is dropped. */
export function folderGroups(draft: Draft, colors: string[], leaveOut: readonly string[] = []): ManifestGroup[] {
  const gone = new Set(leaveOut);
  const shared = sharedStems(draft);
  return draft.conditions.flatMap((c) => {
    const kept = c.stacks.filter((st) => !gone.has(st.path));
    const samples = kept.filter((st) => st.role === ROLE.primary).map((st) => ({ label: stackLabel(c, st, shared), path: st.path, ...timePointOf(st) }));
    if (!samples.length) return [];
    const extras = kept.filter((st) => st.role === ROLE.aux).map((st) => ({ label: stackLabel(c, st, shared), path: st.path, role: ROLE.aux, ...timePointOf(st) }));
    const color = groupColor(draft, c, colors);
    return [{ name: c.name.trim(), color, ...(c.id === draft.control ? { control: true } : {}), stacks: [...samples, ...extras] }];
  });
}

/** The colour a condition's group is written with: its own, or past CONDITION_COLOURS conditions besides the control
    the first colour for every one of them, as the board and the figures draw them (`conditionSeries`, colors.py): colours
    that repeat would tell a reader nothing the names do not. Only the control's colour can be chosen, so none is lost. */
function groupColor(draft: Draft, c: Condition, colors: string[]): string {
  const others = draft.conditions.filter((x) => x.id !== draft.control && x.stacks.length > 0).length;
  const series = c.id !== draft.control && others > CONDITION_COLOURS ? colorAt(0) : c.color;
  return figureHexOf(colors, series) || colors[CONTROL_SERIES]!;
}

/** A stack's `time_point` in a manifest: one time point of a time-lapse, or nothing. */
const timePointOf = (st: DraftStack) => (st.timePoint === undefined ? {} : { time_point: st.timePoint });

/** Whether an analysis's stacks take a role, so extra fields stay out of the means. */
export const usesExtras = (k: AnalysisId) => ANALYSES[k].extras;

type Settings = Record<string, unknown>;

const isObject = (v: unknown): v is Settings => !!v && typeof v === "object" && !Array.isArray(v);

/** The manifest keys of the settings (from the catalog); a loaded file's other domain `params` are kept. */
function settingsPart(analysis: Analysis, s: Settings, extras: Record<string, unknown>): Record<string, unknown> {
  const part = manifestPart(analysis, s);
  return isObject(part.params) && isObject(extras.params) ? { ...part, params: { ...extras.params, ...part.params } } : part;
}

/** One condition as a manifest group, with only the group keys its driver accepts. */
function group(kind: ManifestKind, fields: readonly string[], c: Condition, colorHex: string, isControl: boolean, shared: ReadonlySet<string>): ManifestGroup {
  const stacks = c.stacks.map((st: DraftStack) => {
    const label = stackLabel(c, st, shared);
    return ANALYSES[kind].extras ? { label, path: st.path, role: st.role, ...timePointOf(st) } : { label, path: st.path, ...timePointOf(st) };
  });
  // spaces around a name (a folder's "   Gel") are not part of it; the stacks' paths keep the folder's own
  const g: ManifestGroup = { name: c.name.trim(), stacks };
  if (fields.includes("color")) g.color = colorHex;
  if (fields.includes("background") && c.blanks.length) g.background = c.blanks.length === 1 ? c.blanks[0] : [...c.blanks];
  if (fields.includes("control") && isControl) g.control = true;
  return g;
}

export interface BuildInput {
  kind: ManifestKind;
  /** The analysis's catalog entry (its accepted group keys). */
  analysis: Analysis;
  draft: Draft;
  settings: Settings;
  title: string;
  /** Hex colour of each series index (matplotlib reads hex, not CSS variables). */
  colors: string[];
  /** Keys a loaded manifest carried that the GUI does not edit; kept as they were. */
  extras?: Record<string, unknown>;
}

/** The manifest the batch driver reads for this draft. */
export function buildManifest({ kind, analysis, draft, settings, title, colors, extras = {} }: BuildInput): Manifest {
  const fromSettings = manifestKeys(analysis);
  const keep = Object.fromEntries(Object.entries(extras).filter(([k]) => k !== "groups" && k !== "title" && !fromSettings.includes(k)));
  const shared = sharedStems(draft);
  return {
    title,
    ...keep,
    ...settingsPart(analysis, settings, extras),
    groups: draft.conditions.map((c) => group(kind, analysis.group_fields, c, groupColor(draft, c, colors), c.id === draft.control, shared)),
  };
}

/** Per manifest analysis, the keys only its driver accepts (from the catalog). */
function ownKeys(analyses: readonly Analysis[]): Record<ManifestKind, string[]> {
  const fields = (k: ManifestKind) => analyses.find((a) => a.id === k)?.manifest_fields ?? [];
  const own = (k: ManifestKind) => fields(k).filter((f) => MANIFEST_KINDS.every((o) => o === k || !fields(o).includes(f)));
  return { domains: own("domains"), depth: own("depth"), viability: own("viability") };
}

/**
 * Which analysis a manifest belongs to, from the keys only that analysis reads;
 * null when its keys do not say (e.g. only groups), so the caller must ask the
 * server or the user rather than guess.
 */
export function detectKind(m: Manifest, analyses: readonly Analysis[]): ManifestKind | null {
  const has = (k: string) => k in m;
  const only = ownKeys(analyses);
  const found = MANIFEST_KINDS.filter((kind) => only[kind].some(has));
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
export async function resolveKind(
  m: Manifest,
  analyses: readonly Analysis[],
  validate: (kind: ManifestKind, m: Manifest) => Promise<{ ok: boolean }>,
): Promise<KindResolution> {
  const known = detectKind(m, analyses);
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
    default (`stackLabel`) stay default so renaming a condition updates them. */
export function loadManifest(m: Manifest, folder: string | null, kind: ManifestKind, analysis: Analysis | undefined): Loaded {
  const settings: Settings = analysis ? loadSettings(analysis, m) : {};
  const extras = Object.fromEntries(Object.entries(m).filter(([k]) => k !== "groups" && k !== "title"));
  const others = (m.groups ?? []).map((g) => g.control !== true);
  const read: Condition[] = (m.groups ?? []).map((g, i) => {
    // The control keeps the grey; the others count colours among themselves.
    const rank = others.slice(0, i).filter(Boolean).length;
    const c: Condition = {
      id: newId("c"),
      name: String(g.name ?? ""),
      color: g.control === true ? CONTROL_SERIES : colorAt(rank),
      blanks: g.background === undefined ? [] : Array.isArray(g.background) ? [...g.background] : [g.background],
      stacks: [],
    };
    const stacks = (g.stacks ?? []).map((st) => ({
      ...makeStack(String(st.path)),
      role: st.role === ROLE.aux ? ROLE.aux : ROLE.primary,
      ...(typeof st.time_point === "number" ? { timePoint: st.time_point } : {}),
    }));
    return { ...c, stacks };
  });
  // a label equal to the default stays the default, so renaming a condition still updates it
  const shared = sharedStems({ conditions: read, folder, control: null });
  const conditions = read.map((c, i) => ({
    ...c,
    stacks: c.stacks.map((s, j) => {
      const label = (m.groups ?? [])[i]!.stacks?.[j]?.label;
      return { ...s, label: label === stackLabel(c, s, shared) ? null : String(label) };
    }),
  }));
  const control = conditions[others.indexOf(false)]?.id ?? null;
  return { kind, draft: { conditions, folder, control }, settings, title: typeof m.title === "string" ? m.title : null, extras };
}
