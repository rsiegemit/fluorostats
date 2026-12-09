import { useEffect, useReducer, useState } from "react";
import type { AnalysisId, Manifest } from "@/api/types";
import type { SettingValues } from "@/components";
import { useApp, type PendingRun } from "@/app/store";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { recallExperiment, rememberExperiment } from "@/lib/host/session";
import type { ManifestKind } from "./manifest";
import { emptyDraft, reducer, type Draft } from "./model";

/** A saved experiment that would run as more than one analysis, waiting for the user's pick. */
export interface KindChoice {
  path: string;
  manifest: Manifest;
  choices: ManifestKind[];
}

/** What the experiment being set up keeps while another workspace is shown, until the page reloads
    (the desktop app also keeps it across launches: lib/host/session.ts). */
interface Kept {
  draft: Draft;
  started: boolean;
  analysisId: AnalysisId | null;
  overrides: Partial<Record<AnalysisId, SettingValues>>;
  titleEdit: string | null;
  extras: Record<string, unknown>;
  inputDir: string | null;
  tunedOn: string | null;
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

/** Start the next Experiment from nothing (tests; closing the window does the same). */
export const forgetKeptExperiment = () => writeKept(null);

/** Explore's tune, as a pending run, for an Experiment reached by its tab rather than Set up the experiment. */
function exploreTune(stackPath: string | null): PendingRun | null {
  const { analysis, values } = useAnalyze.getState();
  if (!stackPath || !analysis) return null;
  return { analysis, settings: { ...(values[analysis] ?? {}) }, stackPath };
}

/** The experiment being set up: its conditions and everything chosen or loaded so far, kept when Explore or Results is shown. */
export function useExperimentSetup() {
  const pendingRun = useApp((st) => st.pendingRun);
  const setPendingRun = useApp((st) => st.setPendingRun);
  if (!recalled) {
    recalled = true;
    kept ??= recallExperiment<Kept>();
  }

  const [draft, dispatch] = useReducer(reducer, undefined, () => kept?.draft ?? emptyDraft());
  const [started, setStarted] = useState(kept?.started ?? false);
  const [analysisId, setAnalysisId] = useState<AnalysisId | null>(kept?.analysisId ?? null);
  const [overrides, setOverrides] = useState<Partial<Record<AnalysisId, SettingValues>>>(kept?.overrides ?? {});
  const [titleEdit, setTitleEdit] = useState<string | null>(kept?.titleEdit ?? null);
  const [extras, setExtras] = useState<Record<string, unknown>>(kept?.extras ?? {});
  const [inputDir, setInputDir] = useState<string | null>(kept?.inputDir ?? null);
  const [tunedOn, setTunedOn] = useState<string | null>(kept?.tunedOn ?? null);
  const [notes, setNotes] = useState<string[]>(kept?.notes ?? []);
  useEffect(() => {
    writeKept({ draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, notes });
    rememberExperiment({ draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, notes });
  }, [draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, notes]);
  const [loading, setLoading] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [kindChoice, setKindChoice] = useState<KindChoice | null>(null);

  // Arriving by the tab before anything is set up: take what Explore has tuned, as its button would.
  useEffect(() => {
    if (!useApp.getState().pendingRun && !kept?.started && !kept?.tunedOn) {
      const tune = exploreTune(useApp.getState().stackPath);
      if (tune) setPendingRun(tune);
    }
  }, [setPendingRun]);

  // Arriving from Analyze: take its analysis and the settings tuned there, once.
  useEffect(() => {
    if (!pendingRun) return;
    setAnalysisId(pendingRun.analysis);
    setOverrides((o) => ({ ...o, [pendingRun.analysis]: { ...pendingRun.settings } }));
    setTunedOn(pendingRun.stackPath);
    setPendingRun(null);
  }, [pendingRun, setPendingRun]);

  return {
    draft, dispatch, started, setStarted, analysisId, setAnalysisId, overrides, setOverrides, titleEdit, setTitleEdit,
    extras, setExtras, inputDir, setInputDir, tunedOn, setTunedOn, notes, setNotes, loading, setLoading, startError, setStartError, kindChoice, setKindChoice,
  };
}

export type ExperimentSetup = ReturnType<typeof useExperimentSetup>;
