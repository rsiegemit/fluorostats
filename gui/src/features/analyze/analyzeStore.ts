// Analyze's own state, kept outside the panel so switching inspector tabs keeps
// the chosen analysis, its settings and blank choices.

import { create } from "zustand";
import type { AnalysisId } from "@/api/types";
import type { SettingValues } from "@/components";
import { rememberAnalysis } from "@/lib/defaultAnalysis";

/** Settings a finished run measured a stack with, opened from its board ("Open in Explore"). */
export interface FromRun {
  /** The run's name. */
  name: string;
  analysis: AnalysisId;
  stack: string;
  /** The stack's condition's blanks when it had several: the run subtracted their mean, and so does the preview. */
  blanks?: string[];
}

interface AnalyzeState {
  analysis: AnalysisId | null;
  setAnalysis: (id: AnalysisId) => void;
  /** Open on `id` when no analysis is shown yet (the default for the data at hand): not remembered as a choice, and
      never replacing one already shown, so opening another stack keeps the analysis. */
  settleAnalysis: (id: AnalysisId) => void;
  /** Settings per analysis, so switching back returns to what was set. */
  values: Partial<Record<AnalysisId, SettingValues>>;
  setValues: (id: AnalysisId, v: SettingValues) => void;
  /** Blank chosen per folder: a path, or null for none. Absent = the suggested one. */
  blanks: Record<string, string | null>;
  setBlank: (folder: string, path: string | null) => void;
  /** The run whose settings are in effect, until the user changes one. */
  fromRun: FromRun | null;
  /** Take a run's analysis, settings and (for an analysis that takes one) the blank of its stack's folder. */
  applyRun: (run: FromRun, values: SettingValues, blank: { folder: string; path: string | null } | null) => void;
}

export const useAnalyze = create<AnalyzeState>((set) => ({
  analysis: null,
  setAnalysis: (analysis) => {
    rememberAnalysis(analysis);
    set({ analysis, fromRun: null });
  },
  settleAnalysis: (id) => set((s) => (s.analysis ? s : { analysis: id })),
  values: {},
  setValues: (id, v) => set((s) => ({ values: { ...s.values, [id]: v }, fromRun: null })),
  blanks: {},
  setBlank: (folder, path) => set((s) => ({ blanks: { ...s.blanks, [folder]: path }, fromRun: null })),
  fromRun: null,
  applyRun: (run, v, blank) =>
    set((s) => ({
      analysis: run.analysis,
      values: { ...s.values, [run.analysis]: v },
      blanks: blank ? { ...s.blanks, [blank.folder]: blank.path } : s.blanks,
      fromRun: run,
    })),
}));
