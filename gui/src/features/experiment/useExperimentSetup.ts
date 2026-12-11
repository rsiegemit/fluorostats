import { useEffect, useReducer, useState } from "react";
import type { AnalysisId, Manifest } from "@/api/types";
import type { SettingValues } from "@/components";
import { useApp, type PendingRun } from "@/app/store";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { recallExperiment, rememberExperiment } from "@/lib/host/session";
import { safeLocalStorage } from "@/lib/storage";
import type { ManifestKind } from "./manifest";
import { emptyDraft, inRunOrder, reducer, type Draft } from "./model";
import { saveDraft } from "./savedDrafts";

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
  /** The Explore tune last taken (or passed over for a saved experiment), so only a newer one is taken. */
  tuneSeen: string | null;
  /** The settings that tune gave, to tell whether they still hold. */
  tuned: SettingValues | null;
  notes: string[];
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

function writeKept(next: Kept | null) {
  kept = next;
  try {
    if (next) window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* blocked storage: the draft lasts until a reload */
  }
}

let kept: Kept | null = typeof window === "undefined" ? null : readKept();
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
    the analysis chosen there, or the one whose settings were moved while the first was shown. */
export function exploreTune(stackPath: string | null): PendingRun | null {
  const { analysis, values } = useAnalyze.getState();
  const id = analysis ?? (Object.keys(values)[0] as AnalysisId | undefined);
  if (!stackPath || !id) return null;
  return { analysis: id, settings: { ...(values[id] ?? {}) }, stackPath };
}

/** One string per tune: equal strings, the same tune. */
export const tuneKey = (t: PendingRun | null) => (t ? JSON.stringify([t.analysis, t.stackPath, t.settings]) : null);

/** Whether the settings still are what a tune gave (the preview's blank aside, which is not a setting). */
export function tuneHolds(settings: SettingValues | undefined, tuned: SettingValues | null): boolean {
  if (!tuned) return false;
  const names = new Set([...Object.keys(settings ?? {}), ...Object.keys(tuned)].filter((n) => n !== "blank"));
  return [...names].every((n) => JSON.stringify(settings?.[n]) === JSON.stringify(tuned[n]));
}

/** A saved experiment to continue, started, in the analysis shown (`shown`, with its settings) rather than the one it was saved with. */
function inShownAnalysis(back: Kept, shown: AnalysisId | null, overrides: Kept["overrides"]): Kept {
  if (!shown) return { ...back, started: true };
  return { ...back, started: true, analysisId: shown, overrides: { ...back.overrides, [shown]: overrides[shown] ?? back.overrides[shown] ?? {} } };
}

/** The experiment being set up: its conditions and everything chosen or loaded so far, kept when Explore or Results is shown. */
export function useExperimentSetup() {
  const pendingRun = useApp((st) => st.pendingRun);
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
  const [tuneSeen, setTuneSeen] = useState<string | null>(kept?.tuneSeen ?? null);
  const [tuned, setTuned] = useState<SettingValues | null>(kept?.tuned ?? null);
  const [notes, setNotes] = useState<string[]>(kept?.notes ?? []);
  useEffect(() => {
    const next = { draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, tuneSeen, tuned, notes };
    writeKept(next);
    rememberExperiment(next);
    saveDraft(next); // per dataset, with the engine: continued after a restart (savedDrafts.ts)
  }, [draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, tuneSeen, tuned, notes]);
  const [loading, setLoading] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [kindChoice, setKindChoice] = useState<KindChoice | null>(null);

  // Shown by the tab: take what Explore has tuned since the last tune taken, as its button would.
  useEffect(() => {
    const tune = exploreTune(useApp.getState().stackPath);
    if (!useApp.getState().pendingRun && tune && tuneKey(tune) !== kept?.tuneSeen) setPendingRun(tune);
  }, [setPendingRun]);

  // Arriving from Analyze: take its analysis and the settings tuned there, once.
  useEffect(() => {
    if (!pendingRun) return;
    setAnalysisId(pendingRun.analysis);
    setOverrides((o) => ({ ...o, [pendingRun.analysis]: { ...pendingRun.settings } }));
    setTunedOn(pendingRun.stackPath);
    setTuned({ ...pendingRun.settings });
    setTuneSeen(tuneKey(exploreTune(pendingRun.stackPath)));
    setPendingRun(null);
  }, [pendingRun, setPendingRun]);

  /** Load a kept experiment, every field as it was kept. */
  const load = (back: Kept) => {
    dispatch({ type: "load", draft: back.draft });
    applyKept(back, { started: setStarted, analysisId: setAnalysisId, overrides: setOverrides, titleEdit: setTitleEdit, extras: setExtras, inputDir: setInputDir, tunedOn: setTunedOn, tuneSeen: setTuneSeen, tuned: setTuned, notes: setNotes });
  };
  /** Set the experiment aside under `folder` (its data folder), and bring back the one set aside under `next`: whether there was one. */
  const swap = (folder: string | null, next: string): boolean => {
    const back = swapParked(folder, next, { draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, tuneSeen, tuned, notes });
    if (back) load(back);
    return !!back;
  };
  return {
    swap,
    // continue an experiment saved earlier (savedDrafts.ts): its conditions, in the analysis shown and with its settings
    restore: (back: Kept) => load(inShownAnalysis(back, analysisId, overrides)),
    draft, dispatch, started, setStarted, analysisId, setAnalysisId, overrides, setOverrides, titleEdit, setTitleEdit,
    extras, setExtras, inputDir, setInputDir, tunedOn, setTunedOn, setTuneSeen, tuned, setTuned, notes, setNotes, loading, setLoading, startError, setStartError, kindChoice, setKindChoice,
  };
}

export type ExperimentSetup = ReturnType<typeof useExperimentSetup>;
