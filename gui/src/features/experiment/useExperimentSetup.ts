import { useEffect, useReducer, useState } from "react";
import type { AnalysisId, Manifest } from "@/api/types";
import type { SettingValues } from "@/components";
import { useApp } from "@/app/store";
import type { ManifestKind } from "./manifest";
import { emptyDraft, reducer, type Draft } from "./model";

/** A saved experiment that would run as more than one analysis, waiting for the user's pick. */
export interface KindChoice {
  path: string;
  manifest: Manifest;
  choices: ManifestKind[];
}

/** What the experiment being set up keeps while another workspace is shown, until the page reloads. */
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
let kept: Kept | null = null;

/** Start the next Experiment from nothing (tests; a reload does the same). */
export const forgetKeptExperiment = () => {
  kept = null;
};

/** The experiment being set up: its conditions and everything chosen or loaded so far, kept when Explore or Results is shown. */
export function useExperimentSetup() {
  const pendingRun = useApp((st) => st.pendingRun);
  const setPendingRun = useApp((st) => st.setPendingRun);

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
    kept = { draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, notes };
  }, [draft, started, analysisId, overrides, titleEdit, extras, inputDir, tunedOn, notes]);
  const [loading, setLoading] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [kindChoice, setKindChoice] = useState<KindChoice | null>(null);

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
