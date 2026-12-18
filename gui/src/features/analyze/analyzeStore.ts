// Analyze's own state, kept outside the panel so switching inspector tabs keeps
// the chosen analysis, its settings and blank choices.

import { create } from "zustand";
import type { AnalysisId } from "@/api/types";
import type { SettingValues } from "@/components";
import { rememberAnalysis } from "@/lib/defaultAnalysis";

/** Whether two settings hold the same value under every name, in whatever order their names come (r3 L5). */
function sameSettings(a: SettingValues | undefined, b: SettingValues): boolean {
  if (!a) return false;
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...names].every((n) => JSON.stringify(a[n]) === JSON.stringify(b[n]));
}

/** Settings a finished run measured a stack with, opened from its board ("Open in Explore"). */
interface FromRun {
  /** The run's name. */
  name: string;
  analysis: AnalysisId;
  stack: string;
  /** The stack's condition's blanks when it had several: the run subtracted their mean, and so does the preview. */
  blanks?: string[];
}

interface AnalyzeState {
  /** The analysis shown, for the dataset `owner`. */
  analysis: AnalysisId | null;
  /** The dataset folder the shown analysis (and `values`) belong to; null before one is settled. */
  owner: string | null;
  /** The analysis was taken from a run: the next dataset settled keeps it, and its settings, as chosen for it. */
  claim: boolean;
  /** The analysis the user chose, per dataset folder: opening that dataset again shows it. */
  chosenFor: Record<string, AnalysisId>;
  setAnalysis: (id: AnalysisId) => void;
  /** Show `dataset`'s analysis, settled once per dataset: kept while `dataset` owns it (another stack of the same dataset
      never swaps it), else the one chosen for `dataset`, else `id` (the data's default, not remembered as a choice). A new
      dataset drops the settings tuned on the last one. */
  settleAnalysis: (dataset: string, id: AnalysisId | null) => void;
  /** The dataset `from` stood in for is `to` (the stack's folder, shown while the engine could not say its dataset, and
      the dataset it then said): what was shown and tuned is `to`'s, kept as it is, not settled anew. */
  renameOwner: (from: string, to: string) => void;
  /** Settings per analysis, so switching back returns to what was set. */
  values: Partial<Record<AnalysisId, SettingValues>>;
  /** Whether the settings of each analysis were moved from the stack's own (a reset puts them back). */
  changed: Partial<Record<AnalysisId, boolean>>;
  setValues: (id: AnalysisId, v: SettingValues, changed?: boolean) => void;
  /** What an experiment chose for an analysis, Explore's starting values for it while none is changed there (`seed`). */
  seeded: Partial<Record<AnalysisId, SettingValues>>;
  /** Open Explore on `analysis` with `settings`, the experiment's, as its starting values (a stack opened from a tile of the
      experiment): what Explore had tuned of that analysis is dropped, the experiment's being the newer, so a change made
      there is made to them and a tune taken back carries them (a preset, the settings it filled), never replaces them. */
  seed: (analysis: AnalysisId, settings: SettingValues) => void;
  /** Blank chosen per folder: a path, or null for none. Absent = the suggested one. */
  blanks: Record<string, string | null>;
  /** `undefined` takes the choice back: the suggested blank (a depth run's, the averaged ones). */
  setBlank: (folder: string, path: string | null | undefined) => void;
  /** The run whose settings are in effect, until the user changes one. */
  fromRun: FromRun | null;
  /** Take a run's analysis, settings and (for an analysis that takes one) the blank of its stack's folder. */
  applyRun: (run: FromRun, values: SettingValues, blank: { folder: string; path: string | null } | null) => void;
}

export const useAnalyze = create<AnalyzeState>((set) => ({
  analysis: null,
  owner: null,
  claim: false,
  chosenFor: {},
  setAnalysis: (analysis) => {
    rememberAnalysis(analysis);
    set((s) => ({ analysis, fromRun: null, ...(s.owner !== null ? { chosenFor: { ...s.chosenFor, [s.owner]: analysis } } : {}) }));
  },
  settleAnalysis: (dataset, id) =>
    set((s) => {
      if (s.analysis && s.owner === dataset) return s;
      if (s.analysis && s.claim) return { owner: dataset, claim: false, chosenFor: { ...s.chosenFor, [dataset]: s.analysis } };
      const analysis = s.chosenFor[dataset] ?? id;
      if (!analysis) return s;
      return { analysis, owner: dataset, ...(s.owner !== null ? { values: {}, changed: {}, seeded: {}, fromRun: null } : {}) };
    }),
  renameOwner: (from, to) =>
    set((s) => (s.owner !== from ? s : { owner: to, chosenFor: from in s.chosenFor ? { ...s.chosenFor, [to]: s.chosenFor[from]! } : s.chosenFor })),
  values: {},
  changed: {},
  setValues: (id, v, changed = true) => set((s) => ({ values: { ...s.values, [id]: v }, changed: { ...s.changed, [id]: changed }, fromRun: null })),
  seeded: {},
  seed: (analysis, settings) =>
    set((s) => {
      // seeded again with what it holds, and nothing of its own to drop: left alone, so nothing downstream is asked again
      if (s.analysis === analysis && s.values[analysis] === undefined && sameSettings(s.seeded[analysis], settings)) return s;
      const without = <V>(of: Partial<Record<AnalysisId, V>>) => Object.fromEntries(Object.entries(of).filter(([k]) => k !== analysis)) as Partial<Record<AnalysisId, V>>;
      // the analysis shown stays where it is; another is taken as a run's is, to be settled for the dataset
      const shown = s.analysis === analysis ? {} : { analysis, owner: null, claim: true };
      return { ...shown, seeded: { ...s.seeded, [analysis]: settings }, values: without(s.values), changed: without(s.changed), fromRun: null };
    }),
  blanks: {},
  setBlank: (folder, path) => set((s) => ({ blanks: path === undefined ? Object.fromEntries(Object.entries(s.blanks).filter(([f]) => f !== folder)) : { ...s.blanks, [folder]: path }, fromRun: null })),
  fromRun: null,
  applyRun: (run, v, blank) =>
    set((s) => ({
      analysis: run.analysis,
      owner: null,
      claim: true,
      values: { ...s.values, [run.analysis]: v },
      blanks: blank ? { ...s.blanks, [blank.folder]: blank.path } : s.blanks,
      fromRun: run,
    })),
}));
