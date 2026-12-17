// Experiment draft ⇄ batch manifest, per analysis. The server refuses unknown
// keys, so each analysis writes exactly the keys its driver reads: which keys a
// manifest and its groups accept comes from the catalog (the drivers' own lists),
// what the interface writes for each analysis from the registry (lib/analyses).

import { type Analysis, type AnalysisId, type Manifest, type ManifestGroup, ROLE } from "@/api/types";
import { makeStack, newId, sharedStems, stackLabel } from "./model";
import { ANALYSES } from "@/lib/analyses";
import { loadSettings, manifestKeys, manifestPart } from "@/lib/settingsRequest";
import { CONDITION_COLOURS, CONTROL_SERIES, figureHexOf, figureRampStops, figureSeriesHex, pickConditionColors } from "@/lib/color";
import { colorChosen } from "./draftColors";
import { colorAt } from "./stackEdits";
import type { Condition, Draft, DraftStack } from "./draft";
import { orderedSeries } from "@/lib/series";

/** An analysis run from a batch manifest (catalog `input: "manifest"`). */
export type ManifestKind = AnalysisId;

/** The analyses a batch manifest describes, from the catalog, in its order. */
const manifestKinds = (analyses: readonly Analysis[]): ManifestKind[] => analyses.filter((a) => a.input === "manifest").map((a) => a.id);

/** Whether an analysis runs from a batch manifest (catalog `input`). */
export const isManifestAnalysis = (a: Analysis | undefined) => a?.input === "manifest";

/** Whether a folder analysis, which also runs on an experiment's conditions (quant --conditions; jobs.GROUPED_KINDS is the catalog's `input` too). */
export const isGroupedAnalysis = (a: Partial<Pick<Analysis, "input">> | undefined) => a?.input === "folder";

/** A folder analysis's conditions from the experiment (`--conditions`): each condition with its
    measured stacks (not the files `leaveOut` names), then its extra fields as `role: "aux"` (the run
    records them and does not measure them, `cli_paths.condition_groups`), its paper colour and
    whether it is the control; a condition left with no sample is dropped. */
export function folderGroups(draft: Draft, colors: string[], leaveOut: readonly string[] = [], ramp: readonly string[] = figureRampStops()): ManifestGroup[] {
  const gone = new Set(leaveOut);
  const shared = sharedStems(draft);
  const groups = draft.conditions.flatMap((c) => {
    // in the command line's order (`cli_paths.find_files`, sorted paths), so each stack's replicate number is the one a run
    // of the folder gives it, "x (2).oib" before "x.oib" (r41 app-real L3)
    const kept = c.stacks.filter((st) => !gone.has(st.path)).sort((a, b) => pathOrder(a.path, b.path));
    const samples = kept.filter((st) => st.role === ROLE.primary).map((st) => ({ label: stackLabel(c, st, shared), path: st.path, ...timePointOf(st) }));
    if (!samples.length) return [];
    const extras = kept.filter((st) => st.role === ROLE.aux).map((st) => ({ label: stackLabel(c, st, shared), path: st.path, role: ROLE.aux, ...timePointOf(st) }));
    return [{ c, extras, samples }];
  });
  const color = groupColors(draft, groups.map((g) => g.c), colors, ramp);
  return groups.map(({ c, samples, extras }) => ({ name: c.name.trim(), color: color(c), ...(colorChosen(draft, c) && { color_chosen: true }), ...(c.id === draft.control ? { control: true } : {}), ...(draft.namedBy ? { named_by: draft.namedBy } : {}), stacks: [...samples, ...extras] }));
}

/** Two paths in Python's `sorted` order of paths: folder by folder, each name by its characters' code points. */
export function pathOrder(a: string, b: string): number {
  const [pa, pb] = [a.split(/[\\/]/), b.split(/[\\/]/)];
  for (let i = 0; i < Math.min(pa.length, pb.length); i += 1) if (pa[i] !== pb[i]) return pa[i]! < pb[i]! ? -1 : 1;
  return pa.length - pb.length;
}

/**
 * Each condition's colour as written into the run's groups, over the conditions the run measures (`conditions`): an ordered
 * series (a dose or time course) along the board's ramp on paper (`ramp`), so the spec, the board and the figures give a
 * condition one colour (r13 walk-4 N3); else, and for the control, `groupColor`.
 */
function groupColors(draft: Draft, conditions: readonly Condition[], colors: string[], ramp: readonly string[]): (c: Condition) => string {
  const names = conditions.map((c) => c.name.trim());
  const control = conditions.find((c) => c.id === draft.control)?.name.trim() ?? null;
  const series = new Set(names).size === names.length ? orderedSeries(names, control) : null;
  const hex = series ? pickConditionColors(series, true, control, colors, ramp) : [];
  return (c) => (series && !colorChosen(draft, c) ? hex[series.indexOf(c.name.trim())] : "") || groupColor(draft, c, colors);
}

/** The colour a condition's group is written with: its own, or past CONDITION_COLOURS conditions besides the control
    the first colour for every one of them, as the board and the figures draw them (`conditionSeries`, colors.py): colours
    that repeat would tell a reader nothing the names do not. A colour the user chose is kept. */
function groupColor(draft: Draft, c: Condition, colors: string[]): string {
  const others = draft.conditions.filter((x) => x.id !== draft.control && x.stacks.length > 0).length;
  const series = c.id !== draft.control && !colorChosen(draft, c) && others > CONDITION_COLOURS ? colorAt(0) : c.color;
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
function group(kind: ManifestKind, fields: readonly string[], c: Condition, colorHex: string, isControl: boolean, shared: ReadonlySet<string>, chosen: boolean): ManifestGroup {
  const stacks = c.stacks.map((st: DraftStack) => {
    const label = stackLabel(c, st, shared);
    return ANALYSES[kind].extras ? { label, path: st.path, role: st.role, ...timePointOf(st) } : { label, path: st.path, ...timePointOf(st) };
  });
  // spaces around a name (a folder's "   Gel") are not part of it; the stacks' paths keep the folder's own
  const g: ManifestGroup = { name: c.name.trim(), stacks };
  if (fields.includes("color")) g.color = colorHex;
  if (fields.includes("color_chosen") && chosen) g.color_chosen = true;
  if (fields.includes("background") && c.blanks.length) g.background = c.blanks.length === 1 ? c.blanks[0] : [...c.blanks];
  if (fields.includes("control") && isControl) g.control = true;
  return g;
}

interface BuildInput {
  kind: ManifestKind;
  /** The analysis's catalog entry (its accepted group keys). */
  analysis: Analysis;
  draft: Draft;
  settings: Settings;
  title: string;
  /** Hex colour of each series index (matplotlib reads hex, not CSS variables). */
  colors: string[];
  /** Hex stops of the paper ramp an ordered series is drawn along (`figureRampStops`). */
  ramp?: readonly string[];
  /** Keys a loaded manifest carried that the GUI does not edit; kept as they were. */
  extras?: Record<string, unknown>;
}

/** The manifest the batch driver reads for this draft. */
export function buildManifest({ kind, analysis, draft, settings, title, colors, ramp = figureRampStops(), extras = {} }: BuildInput): Manifest {
  const fromSettings = manifestKeys(analysis);
  const keep = Object.fromEntries(Object.entries(extras).filter(([k]) => k !== "groups" && k !== "title" && !fromSettings.includes(k)));
  const shared = sharedStems(draft);
  const color = groupColors(draft, draft.conditions.filter((c) => c.stacks.length > 0), colors, ramp);
  return {
    title,
    ...(draft.folder ? { data_folder: draft.folder } : {}),
    ...keep,
    ...settingsPart(analysis, settings, extras),
    groups: draft.conditions.map((c) => group(kind, analysis.group_fields, c, color(c), c.id === draft.control, shared, colorChosen(draft, c))),
  };
}

/** Per manifest analysis, the keys only its driver accepts (from the catalog). */
function ownKeys(analyses: readonly Analysis[]): Map<ManifestKind, string[]> {
  const kinds = manifestKinds(analyses);
  const fields = (k: ManifestKind) => analyses.find((a) => a.id === k)?.manifest_fields ?? [];
  const own = (k: ManifestKind) => fields(k).filter((f) => kinds.every((o) => o === k || !fields(o).includes(f)));
  return new Map(kinds.map((k) => [k, own(k)]));
}

/**
 * Which analysis a manifest belongs to, from the keys only that analysis reads;
 * null when its keys do not say (e.g. only groups), so the caller must ask the
 * server or the user rather than guess.
 */
export function detectKind(m: Manifest, analyses: readonly Analysis[]): ManifestKind | null {
  const has = (k: string) => k in m;
  const found = [...ownKeys(analyses)].filter(([, own]) => own.some(has)).map(([kind]) => kind);
  // keys several analyses read (a channel and a surface) do not say which: the server, then the user, is asked
  return found.length === 1 ? found[0]! : null;
}

type KindResolution = { kind: ManifestKind } | { choices: ManifestKind[] };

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
  const kinds = manifestKinds(analyses);
  const checks = await Promise.all(kinds.map((k) => validate(k, m).then((r) => r.ok, () => false)));
  const valid = kinds.filter((_, i) => checks[i]);
  if (valid.length === 1) return { kind: valid[0]! };
  return { choices: valid.length ? valid : kinds };
}

interface Loaded {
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
  // `data_folder` is the draft's folder, written again by `buildManifest`, never an extra that could outlive a change of folder
  const extras = Object.fromEntries(Object.entries(m).filter(([k]) => k !== "groups" && k !== "title" && k !== "data_folder"));
  const others = (m.groups ?? []).map((g) => g.control !== true);
  const read: Condition[] = (m.groups ?? []).map((g, i) => {
    // The control keeps the grey; the others count colours among themselves; a colour the user chose, one of the
    // palette's, is kept (a hand-written hex no slot holds takes the next slot in turn)
    const rank = others.slice(0, i).filter(Boolean).length;
    const slot = g.color_chosen === true && typeof g.color === "string" ? figureSeriesHex().indexOf(g.color.toLowerCase()) : -1;
    const c: Condition = {
      id: newId("c"),
      name: String(g.name ?? ""),
      color: slot >= 0 ? slot : g.control === true ? CONTROL_SERIES : colorAt(rank),
      ...(slot >= 0 && { colorChosen: true }),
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
