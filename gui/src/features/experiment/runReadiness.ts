import type { Analysis, AnalysisId } from "@/api/types";
import { seriesVar } from "@/lib/color";
import { basename } from "@/lib/format";
import type { useFolderInputs } from "./FolderInput";
import { isManifestKind, usesExtras } from "./manifest";
import { count, type Counts, countDraft, type Draft, readiness } from "./model";
import type { MappedProblem } from "./problems";
import { unusable } from "./unreadable";
import type { Validation } from "./useValidation";

/** A problem to fix before running, with the condition it is about (for a jump link). */
export interface ChecklistItem {
  key: string;
  text: string;
  condition?: { id: string; name: string; color: string };
}

export interface RunState {
  analysis: Analysis | undefined;
  /** The analysis when it runs on the experiment's conditions (`useAnalysisChoice`), null for a folder by itself. */
  sheetKind: AnalysisId | null;
  blanksUsed: boolean;
  draft: Draft;
  validation: Validation;
  mapped: MappedProblem[];
  folderInputs: ReturnType<typeof useFolderInputs>;
  effectiveInput: string | null;
  /** Why the command would refuse a typed setting (`settingProblems`). */
  settingProblems: string[];
  /** The first stack the run reads (of the experiment, or of the folder), and its z planes once read (null until then). */
  firstStack?: string | null;
  firstPlanes: number | null;
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The stacks the server cannot read, by draft id. */
export const unreadableIds = (mapped: readonly MappedProblem[]) => mapped.filter((p) => p.unreadable).flatMap((p) => p.stackIds);

const fixSentence = (n: number) => `Fix the ${n === 1 ? "problem" : `${n} problems`} marked beside the conditions to run.`;

/** The files that cannot run, in one line: "A file cannot be read…", "2 files cannot be used…" (`unusable`). */
const unreadableSentence = (mapped: readonly MappedProblem[]) => {
  const n = unreadableIds(mapped).length;
  const verb = unusable(n, mapped.reduce((a, p) => a + (p.unfit ?? 0), 0));
  return n === 1 ? `A file ${verb}. Leave it out to run the rest.` : `${n} files ${verb}. Leave them out to run the rest.`;
};

/** Why the conditions' names cannot name a run's groups: one without a name, or two alike; null when they can. */
function nameProblem(draft: Draft): string | null {
  const names = draft.conditions.filter((c) => c.stacks.length).map((c) => c.name.trim());
  if (names.some((n) => !n)) return "Name every condition to run.";
  return new Set(names).size < names.length ? "Two conditions share a name: rename one to run." : null;
}

/** The one-line summary of what a run would read, and why it cannot start yet (null when it can). */
function readinessOf({ analysis, sheetKind, blanksUsed, draft, validation, mapped, folderInputs, effectiveInput, settingProblems }: RunState, counts: Counts) {
  let blocked: string | null = null;
  let summary = "";
  if (!analysis) blocked = "Loading the analyses…";
  else if (sheetKind) {
    summary = readiness(draft, { blanks: blanksUsed, extras: usesExtras(sheetKind) });
    if (!counts.conditions) blocked = "Add a condition with stacks first.";
    else if (!usesExtras(sheetKind) && !counts.samples) blocked = "Every stack is marked extra: mark at least one as a sample to run.";
    // a folder analysis is not checked by the server before it runs: names it cannot tell apart are refused here
    else if (!isManifestKind(sheetKind) && nameProblem(draft)) blocked = nameProblem(draft);
    else if (validation.state === "problems")
      // as many as the conditions show: missing files of one condition are one problem there
      blocked = fixSentence(mapped.length);
    else if (validation.state === "error") blocked = `The experiment could not be checked: ${validation.message}`;
    else if (mapped.length)
      // problems found before asking the server (files it cannot read, stacks without the channels asked for)
      blocked = mapped.every((p) => p.unreadable) ? unreadableSentence(mapped) : fixSentence(mapped.length);
  } else {
    // as the condition sheet says it ("4 stacks in two conditions"); 2D coverage reads pictures, not stacks
    const unit = analysis?.id === "quant2d" ? "image" : "stack";
    summary = folderInputs.pending ? "Counting stacks…" : `${plural(folderInputs.stacks, unit)} in ${count(folderInputs.conditions, "condition", undefined, true)}`;
    if (!effectiveInput) blocked = "Choose the folder to analyse.";
    // until the files are listed, what Run would ask about them (files named like blanks) is unknown
    else if (folderInputs.pending) blocked = "Counting stacks…";
    else if (!folderInputs.stacks) blocked = "The folder has no stacks or images to analyse.";
    // a file the server cannot read is left out before the run, never found failing in it
    else if (mapped.some((p) => p.unreadable)) blocked = mapped.length === 1 ? mapped[0]!.text : unreadableSentence(mapped);
  }
  return { blocked: blocked ?? settingProblems[0] ?? null, summary };
}

/** A warning the run may go ahead despite: 2D coverage on a folder whose first stack has several planes. */
function warningOf({ analysis, folderInputs, firstStack, firstPlanes }: RunState): string | null {
  const first = firstStack ?? folderInputs.first;
  if (analysis?.id !== "quant2d" || !first || !firstPlanes || firstPlanes < 2) return null;
  return `${basename(first)} is a z-stack of ${firstPlanes} slices, and 2D coverage reads single-slice images: choose 3D network and coverage for z-stacks.`;
}

/** What to fix before running: each problem, with its condition, then a failed check. */
function checklistOf({ mapped, draft, validation }: RunState): ChecklistItem[] {
  const problems = mapped.map((p, i) => {
    const c = draft.conditions.find((x) => x.id === p.conditionId);
    return { key: `${i}-${p.text}`, text: p.text, condition: c ? { id: c.id, name: c.name, color: seriesVar(c.color) } : undefined };
  });
  return validation.state === "error" ? [...problems, { key: "error", text: validation.message }] : problems;
}

/** Everything the run column and the sheet say about whether, and on what, the experiment can run. */
export function describeRun(state: RunState) {
  const { sheetKind, draft, validation, folderInputs } = state;
  const counts = countDraft(draft);
  // an analysis without extra fields runs its samples only (the marked stacks are left out)
  const extras = !!sheetKind && usesExtras(sheetKind);
  return {
    counts,
    ...readinessOf(state, counts),
    warning: warningOf(state),
    checking: !!sheetKind && validation.state === "checking",
    checklist: checklistOf(state),
    ignoredExtras: sheetKind && !extras ? counts.extras : 0,
    runCount: sheetKind ? counts.samples + (extras ? counts.extras : 0) : folderInputs.stacks,
    runLabel: sheetKind ? "Run the experiment" : "Run the analysis",
  };
}
