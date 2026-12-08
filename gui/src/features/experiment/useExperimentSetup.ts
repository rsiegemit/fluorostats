import { useEffect, useReducer, useState } from "react";
import type { AnalysisId, Manifest } from "@/api/types";
import type { SettingValues } from "@/components";
import { useApp } from "@/app/store";
import type { ManifestKind } from "./manifest";
import { emptyDraft, reducer } from "./model";

/** A saved experiment that would run as more than one analysis, waiting for the user's pick. */
export interface KindChoice {
  path: string;
  manifest: Manifest;
  choices: ManifestKind[];
}

/** The experiment being set up: its conditions and everything chosen or loaded so far. */
export function useExperimentSetup() {
  const pendingRun = useApp((st) => st.pendingRun);
  const setPendingRun = useApp((st) => st.setPendingRun);

  const [draft, dispatch] = useReducer(reducer, undefined, emptyDraft);
  const [started, setStarted] = useState(false);
  const [analysisId, setAnalysisId] = useState<AnalysisId | null>(null);
  const [overrides, setOverrides] = useState<Partial<Record<AnalysisId, SettingValues>>>({});
  const [titleEdit, setTitleEdit] = useState<string | null>(null);
  const [extras, setExtras] = useState<Record<string, unknown>>({});
  const [inputDir, setInputDir] = useState<string | null>(null);
  const [tunedOn, setTunedOn] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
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
