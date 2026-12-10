// Analyze's own state, kept outside the panel so switching inspector tabs keeps
// the chosen analysis, its settings and blank choices.

import { create } from "zustand";
import type { AnalysisId } from "@/api/types";
import type { SettingValues } from "@/components";
import { rememberAnalysis } from "@/lib/defaultAnalysis";

interface AnalyzeState {
  analysis: AnalysisId | null;
  setAnalysis: (id: AnalysisId) => void;
  /** Settings per analysis, so switching back returns to what was set. */
  values: Partial<Record<AnalysisId, SettingValues>>;
  setValues: (id: AnalysisId, v: SettingValues) => void;
  /** Blank chosen per folder: a path, or null for none. Absent = the suggested one. */
  blanks: Record<string, string | null>;
  setBlank: (folder: string, path: string | null) => void;
}

export const useAnalyze = create<AnalyzeState>((set) => ({
  analysis: null,
  setAnalysis: (analysis) => {
    rememberAnalysis(analysis);
    set({ analysis });
  },
  values: {},
  setValues: (id, v) => set((s) => ({ values: { ...s.values, [id]: v } })),
  blanks: {},
  setBlank: (folder, path) => set((s) => ({ blanks: { ...s.blanks, [folder]: path } })),
}));
