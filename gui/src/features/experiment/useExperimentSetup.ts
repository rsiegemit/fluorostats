import { useEffect, useReducer, useRef, useState } from "react";
import type { AnalysisId, Manifest } from "@/api/types";
import type { GivenValues, SettingValues } from "@/components";
import { useApp, type PendingRun } from "@/app/store";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { setHasRunnable } from "@/lib/host/menuState";
import { recallExperiment, rememberExperiment } from "@/app/session";
import { safeLocalStorage } from "@/lib/storage";
import { within } from "@/lib/format";
import { committedPath } from "@/lib/committedPath";
import type { ManifestKind } from "./manifest";
import { emptyDraft, inRunOrder, reducer } from "./model";
import { saveDraft } from "./savedDrafts";
import { draftPaths, fromElsewhere } from "./openDataset";
import { SAVE_LABELS } from "./savedObjects";
import { SHORTCUTS_2D } from "./shortcuts2d";
import type { Draft } from "./draft";

/** A saved experiment that would run as more than one analysis, waiting for the user's pick. */
export interface KindChoice {
  path: string;
  manifest: Manifest;
  choices: ManifestKind[];
}

/** What the experiment being set up keeps while another workspace is shown, until the page reloads
    (the desktop app also keeps it across launches: lib/host/session.ts). */
export interface Kept {
  draft: Draft;
  started: boolean;
  analysisId: AnalysisId | null;
  overrides: Partial<Record<AnalysisId, SettingValues>>;
  titleEdit: string | null;
  extras: Record<string, unknown>;
  inputDir: string | null;
  tunedOn: string | null;
  /** The analysis Explore's settings were taken for: "As tuned on …" is said of it alone (absent in an experiment kept before it was recorded). */
  tunedFor?: AnalysisId | null;
  /** The Explore tune last taken (or passed over for a saved experiment), so only a newer one is taken. */
  tuneSeen: string | null;
  /** The settings taken from Explore, to tell whether they still hold; with no `tunedOn`, Explore's own values for its
      stack (its channel, the dye's name), which the settings show as set from there, never as changes. */
  tuned: SettingValues | null;
  notes: string[];
  /** The open dataset the user chose to keep this experiment beside ("Keep this one"): not asked again for it. */
  keptOn?: string | null;
}
/** Kept in the window's session storage too, so a reload (or the app's webview reloading) keeps the
    draft; closing the window ends the session and the draft with it. */
const SESSION_KEY = "fluorostats.experimentDraft";

function readKept(): Kept | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Kept) : null;
  } catch {
    return null; // blocked or corrupt: start from nothing
  }
}

/** The draft has a stack a run would measure: the menu's Run Experiment is offered (`setHasRunnable`). */
const runnable = (k: Kept | null) => !!k && k.draft.conditions.some((c) => c.stacks.length > 0);

function writeKept(next: Kept | null) {
  kept = next;
  setHasRunnable(runnable(next));
  try {
    if (next) window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* blocked storage: the draft lasts until a reload */
  }
}

let kept: Kept | null = typeof window === "undefined" ? null : readKept();
setHasRunnable(runnable(kept));
/** Whether the desktop app's kept experiment (from the last launch) has been read. */
let recalled = false;

/** Experiments set aside when another dataset was opened, by their data folder, so going back to that dataset brings its own back. */
const PARKED_KEY = "fluorostats.parkedExperiments";

function readParked(): Record<string, Kept> {
  try {
    const value: unknown = JSON.parse(safeLocalStorage()?.getItem(PARKED_KEY) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, Kept>) : {};
  } catch {
    return {}; // corrupt: none set aside
  }
}

function writeParked(parked: Record<string, Kept>) {
  try {
    safeLocalStorage()?.setItem(PARKED_KEY, JSON.stringify(parked));
  } catch {
    /* storage full or blocked: the set-aside experiment is not kept */
  }
}

/** Park `current` under `folder` and take back what was parked under `next` (null when nothing was). */
function swapParked(folder: string | null, next: string, current: Kept): Kept | null {
  const parked = readParked();
  const rest = Object.fromEntries(Object.entries(parked).filter(([k]) => k !== next));
  writeParked(folder ? { ...rest, [folder]: current } : rest);
  return parked[next] ?? null;
}

/** A setter for each kept field but the draft (which the reducer loads). */
type Setters = { [K in Exclude<keyof Kept, "draft">]?: (value: Kept[K]) => void };

/** Put every kept field back with its setter. */
function applyKept(back: Kept, set: Setters) {
  for (const key of Object.keys(set) as (keyof Setters)[]) (set[key] as ((v: unknown) => void) | undefined)?.(back[key]);
}

/** Start the next Experiment from nothing (tests; closing the window does the same). */
export const forgetKeptExperiment = () => writeKept(null);

/** Explore's tune, as a pending run, for an Experiment reached by its tab rather than Set up the experiment:
    the analysis chosen there, or the one whose settings were moved while the first was shown; none for a stack of
    another dataset than the one Explore settled its analysis on (`owner`). */
export function exploreTune(stackPath: string | null): PendingRun | null {
  const { analysis, values, changed, owner } = useAnalyze.getState();
  const id = analysis ?? (Object.keys(values)[0] as AnalysisId | undefined);
  const ofOwner = (p: string) => !owner || within(p, owner);
  if (!stackPath || !id || !ofOwner(stackPath)) return null;
  // saving the objects off is the run's default, never a tune: carried, it would read as the user's choice
  // nor comparing the 2D shortcuts left off, which a single stack never needs: the experiment's stacks decide it, as on
  // a fill from a folder (r13 walk-3 R13-4)
  const { [SAVE_LABELS]: save, [SHORTCUTS_2D]: shortcuts, ...rest } = values[id] ?? {};
  const settings = { ...rest, ...(save === false || save === undefined ? {} : { [SAVE_LABELS]: save }), ...(shortcuts === true ? { [SHORTCUTS_2D]: true } : {}) };
  return { analysis: id, settings, stackPath, changed: values[id] !== undefined && changed[id] !== false };
}

/** One string per tune: equal strings, the same tune. */
export const tuneKey = (t: PendingRun | null) => (t ? JSON.stringify([t.analysis, t.stackPath, t.settings]) : null);

/** Explore's tune to put to the experiment when it is shown by its tab, or null: none while Explore holds no values of its own for
    the analysis (`explored`: nothing was tuned in it, nor put back), which would replace what the experiment chose (a preset and
    the settings it filled among it) with an empty set; none for the one already taken (`seen`). While the experiment is `held`
    (of another dataset, the user yet to say which to keep) it waits as a pending run whatever it holds. */
export function tuneToTake(tune: PendingRun | null, explored: boolean, seen: string | null | undefined, held: boolean): PendingRun | null {
  if (!tune) return null;
  return held || (explored && tuneKey(tune) !== seen) ? tune : null;
}

/** Whether the settings still are what a tune gave (the preview's blank aside, which is not a setting). */
export function tuneHolds(settings: SettingValues | undefined, tuned: SettingValues | null): boolean {
  if (!tuned) return false;
  const names = new Set([...Object.keys(settings ?? {}), ...Object.keys(tuned)].filter((n) => n !== "blank"));
  return [...names].every((n) => JSON.stringify(settings?.[n]) === JSON.stringify(tuned[n]));
}

/** The experiment's settings for its analysis, put to Explore as its starting values for a stack opened from one of its tiles: what
    is seen and changed there is what the experiment chose (a preset, the settings it filled), and a change taken back adds to it.
    Nothing where the experiment has chosen none (the blank is Explore's own choice, never a setting). */
const EXPLORE_PATH = "/";

/** Whether leaving Experiment for `pathname` seeds Explore: it is Explore, with a stack open, and that stack is of the experiment's
    dataset (not `elsewhere`: Explore would start from settings chosen for other data). */
export const seedsExplore = (pathname: string, stackPath: string | null, elsewhere: boolean) => pathname === EXPLORE_PATH && !!stackPath && !elsewhere;

export function seedExplore() {
  const seed = experimentSeed(kept);
  if (seed) useAnalyze.getState().seed(seed.analysis, seed.settings);
}

/** What `seedExplore` puts to Explore: the analysis and the settings the experiment chose for it, or null where it chose none. */
export function experimentSeed(experiment: Pick<Kept, "analysisId" | "overrides"> | null): { analysis: AnalysisId; settings: SettingValues } | null {
  const analysis = experiment?.analysisId;
  const settings = Object.fromEntries(Object.entries((analysis && experiment.overrides[analysis]) || {}).filter(([name]) => name !== "blank"));
  return analysis && Object.keys(settings).length > 0 ? { analysis, settings } : null;
}

/** Leaving Experiment for Explore by whatever way (the top bar, the View menu, ⌘1, the palette, Back): Explore starts from what the
    experiment chose, as a tile's open does (`seedExplore`), so a change made there is added to it when its tune is taken back. Not
    where Explore has no stack open, nor where the stack open is of another dataset than the experiment's (`elsewhere`). */
function useSeedOnLeaving(elsewhere: boolean) {
  const apart = useRef(elsewhere);
  useEffect(() => {
    apart.current = elsewhere;
  }, [elsewhere]);
  useEffect(
    () => () => {
      // where the router is going, never the browser's address, which a transition may not have changed yet (r3 L6)
      if (seedsExplore(committedPath(), useApp.getState().stackPath, apart.current)) seedExplore();
    },
    [],
  );
}

/** The values the app set rather than the person, for the settings form (`GivenValues`): Explore's tune (`tuned`, when
    its line is shown), then each later stage's values that differ from the one before it (`stages`: the settings after
    it and where they came from, "the stacks' depth"), never one the person set (`overrides`): a stage keeps the person's
    values, so a value a stage replaced (a default Explore carried over) is the app's. Undefined when none.
    `tunedFrom`: where the tune's values are said to come from. */
export function givenValues(chosen: SettingValues, stages: readonly (readonly [SettingValues, string])[], tuned: SettingValues | null, overrides: SettingValues | undefined, tunedFrom = "Explore"): GivenValues | undefined {
  const values: SettingValues = { ...tuned };
  const fromEach: Record<string, string> = {};
  let before = chosen;
  for (const [after, from] of stages) {
    for (const name of Object.keys(after))
      if (JSON.stringify(overrides?.[name]) !== JSON.stringify(after[name]) && JSON.stringify(after[name]) !== JSON.stringify(before[name])) {
        values[name] = after[name];
        fromEach[name] = from;
      }
    before = after;
  }
  if (!Object.keys(values).length) return undefined;
  return { values, from: tunedFrom, ...(Object.keys(fromEach).length ? { fromEach } : {}) };
}

/** The Explore tune the settings line names, or null: one of the analysis shown (an experiment kept before the tune's
    analysis was recorded counts it so), while its settings are not all back at their defaults. */
export function tuneShown(tunedOn: string | null, tunedFor: AnalysisId | null | undefined, kind: AnalysisId | null, settings: SettingValues | undefined): string | null {
  if (!tunedOn || !kind) return null;
  if (tunedFor !== undefined && tunedFor !== kind) return null;
  return settings && Object.keys(settings).length > 0 ? tunedOn : null;
}

/** What Explore gave the analysis shown, for `givenValues`: its tune while the line names it ("Explore"); Explore's own
    values for its stack when nothing was tuned there ("the stack in Explore"), so they never read as changes. */
export function fromExplore(setup: Pick<Kept, "tunedOn" | "tunedFor" | "tuned">, kind: AnalysisId | null, settings: SettingValues | undefined): { tuned: SettingValues | null; from: string } {
  if (tuneShown(setup.tunedOn, setup.tunedFor, kind, settings)) return { tuned: setup.tuned, from: "Explore" };
  return { tuned: !setup.tunedOn && kind !== null && setup.tunedFor === kind ? setup.tuned : null, from: "the stack in Explore" };
}

/** A saved experiment to continue, started, in the analysis and settings it was saved with; one saved before it had an
    analysis takes the one shown (`shown`, with its settings). */
function inShownAnalysis(back: Kept, shown: AnalysisId | null, overrides: Kept["overrides"]): Kept {
  if (back.analysisId || !shown) return { ...back, started: true };
  return { ...back, started: true, analysisId: shown, overrides: { ...back.overrides, [shown]: overrides[shown] ?? back.overrides[shown] ?? {} } };
}

interface TuneSetters {
  setAnalysisId: (id: AnalysisId) => void;
  setOverrides: (f: (o: Kept["overrides"]) => Kept["overrides"]) => void;
  setTunedOn: (path: string | null) => void;
  setTunedFor: (id: AnalysisId | null) => void;
  setTuned: (values: SettingValues | null) => void;
  setTuneSeen: (key: string | null) => void;
}

/** Take Explore's tune: on arriving from Analyze, once; shown by the tab, what Explore has tuned since the last tune taken
    (as its button would), or a tune of another dataset than the experiment's. Never while `held` (the experiment is of
    another dataset and the user has not said which to keep: Start from the open one takes it, Keep this one drops it). */
function useTakeTune(held: boolean, set: TuneSetters) {
  const pendingRun = useApp((st) => st.pendingRun);
  const setPendingRun = useApp((st) => st.setPendingRun);
  useEffect(() => {
    const own = exploreTune(useApp.getState().stackPath);
    const tune = tuneToTake(own, !!own && useAnalyze.getState().values[own.analysis] !== undefined, kept?.tuneSeen, held);
    if (!useApp.getState().pendingRun && tune) setPendingRun(tune);
  }, [setPendingRun, held]);
  useEffect(() => {
    if (!pendingRun || held) return;
    set.setAnalysisId(pendingRun.analysis);
    set.setOverrides((o) => ({ ...o, [pendingRun.analysis]: { ...pendingRun.settings } }));
    // settings put back to the stack's own are not a tune to name
    const tuned = pendingRun.changed !== false;
    set.setTunedOn(tuned ? pendingRun.stackPath : null);
    set.setTunedFor(pendingRun.analysis);
    set.setTuned({ ...pendingRun.settings });
    set.setTuneSeen(tuneKey(exploreTune(pendingRun.stackPath)));
    setPendingRun(null);
    // the setters are React's own, stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRun, setPendingRun, held]);
}

/** The experiment being set up: its conditions and everything chosen or loaded so far, kept when Explore or Results is shown.
    `open`: the dataset the window has open (`useOpenDataset`); while the experiment comes from another one and the
    user has not said which to keep (`switchPending`), Explore's tune waits, so nothing changes before the answer. */
export function useExperimentSetup(open: string | null = null) {
  const setPendingRun = useApp((st) => st.setPendingRun);
  if (!recalled) {
    recalled = true;
    kept ??= recallExperiment<Kept>();
  }

  const [draft, dispatch] = useReducer(reducer, undefined, () => inRunOrder(kept?.draft ?? emptyDraft()));
  const [started, setStarted] = useState(kept?.started ?? false);
  const [analysisId, setAnalysisId] = useState<AnalysisId | null>(kept?.analysisId ?? null);
  const [overrides, setOverrides] = useState<Partial<Record<AnalysisId, SettingValues>>>(kept?.overrides ?? {});
  const [titleEdit, setTitleEdit] = useState<string | null>(kept?.titleEdit ?? null);
  const [extras, setExtras] = useState<Record<string, unknown>>(kept?.extras ?? {});
  const [inputDir, setInputDir] = useState<string | null>(kept?.inputDir ?? null);
  const [tunedOn, setTunedOn] = useState<string | null>(kept?.tunedOn ?? null);
  const [tunedFor, setTunedFor] = useState<AnalysisId | null | undefined>(kept?.tunedFor);
  const [tuneSeen, setTuneSeen] = useState<string | null>(kept?.tuneSeen ?? null);
  const [tuned, setTuned] = useState<SettingValues | null>(kept?.tuned ?? null);
  const [notes, setNotes] = useState<string[]>(kept?.notes ?? []);
  const [keptOn, setKeptOn] = useState<string | null>(kept?.keptOn ?? null);
  useEffect(() => {
    const next = { draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, tunedFor, tuneSeen, tuned, notes, keptOn };
    writeKept(next);
    rememberExperiment(next);
    saveDraft(next); // per dataset, with the engine: continued after a restart (savedDrafts.ts)
  }, [draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, tunedFor, tuneSeen, tuned, notes, keptOn]);
  const [loading, setLoading] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [kindChoice, setKindChoice] = useState<KindChoice | null>(null);
  // the experiment comes from another dataset than the one open, and the user has not said which to keep
  const elsewhere = fromElsewhere(draftPaths(draft), open);
  const switchPending = keptOn !== open && elsewhere;
  useTakeTune(switchPending, { setAnalysisId, setOverrides, setTunedOn, setTunedFor, setTuned, setTuneSeen });
  useSeedOnLeaving(elsewhere);

  /** Keep the experiment as it is beside the open dataset: its tune is passed over, and the question not asked again. */
  const keepThisOne = () => {
    setKeptOn(open);
    const waiting = useApp.getState().pendingRun;
    if (waiting) setTuneSeen(tuneKey(waiting));
    setPendingRun(null);
  };

  /** Load a kept experiment, every field as it was kept. */
  const load = (back: Kept) => {
    dispatch({ type: "load", draft: back.draft });
    applyKept({ ...back, keptOn: back.keptOn ?? null }, { started: setStarted, analysisId: setAnalysisId, overrides: setOverrides, titleEdit: setTitleEdit, extras: setExtras, inputDir: setInputDir, tunedOn: setTunedOn, tunedFor: (v) => setTunedFor(v ?? undefined), tuneSeen: setTuneSeen, tuned: setTuned, notes: setNotes, keptOn: (v) => setKeptOn(v ?? null) });
  };
  /** Set the experiment aside under `folder` (its data folder), and bring back the one set aside under `next`: whether there was one. */
  const swap = (folder: string | null, next: string): boolean => {
    const back = swapParked(folder, next, { draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, tunedFor, tuneSeen, tuned, notes, keptOn });
    if (back) load(back);
    return !!back;
  };
  return {
    swap, switchPending, elsewhere, keepThisOne,
    // continue an experiment saved earlier (savedDrafts.ts): its conditions, analysis and settings
    restore: (back: Kept) => load(inShownAnalysis(back, analysisId, overrides)),
    draft, dispatch, started, setStarted, analysisId, setAnalysisId, overrides, setOverrides, titleEdit, setTitleEdit,
    extras, setExtras, inputDir, setInputDir, tunedOn, setTunedOn, tunedFor, setTuneSeen, tuned, setTuned, notes, setNotes, loading, setLoading, startError, setStartError, kindChoice, setKindChoice,
  };
}

export type ExperimentSetup = ReturnType<typeof useExperimentSetup>;
