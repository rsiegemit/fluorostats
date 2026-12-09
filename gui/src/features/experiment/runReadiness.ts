import type { Analysis } from "@/api/types";
import { seriesVar } from "@/lib/color";
import type { useFolderInputs } from "./FolderInput";
import { type ManifestKind, usesExtras } from "./manifest";
import { type Counts, countDraft, type Draft, readiness } from "./model";
import type { MappedProblem } from "./problems";
import type { Validation } from "./useValidation";

/** A problem to fix before running, with the condition it is about (for a jump link). */
export interface ChecklistItem {
  key: string;
  text: string;
  condition?: { id: string; name: string; color: string };
}

export interface RunState {
  analysis: Analysis | undefined;
  manifestKind: ManifestKind | null;
  blanksUsed: boolean;
  draft: Draft;
  validation: Validation;
  mapped: MappedProblem[];
  folderInputs: ReturnType<typeof useFolderInputs>;
  effectiveInput: string | null;
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The one-line summary of what a run would read, and why it cannot start yet (null when it can). */
function readinessOf({ analysis, manifestKind, blanksUsed, draft, validation, folderInputs, effectiveInput }: RunState, counts: Counts) {
  let blocked: string | null = null;
  let summary = "";
  if (!analysis) blocked = "Loading the analyses…";
  else if (manifestKind) {
    summary = readiness(draft, { blanks: blanksUsed, extras: usesExtras(manifestKind) });
    if (!counts.conditions) blocked = "Add a condition with stacks first.";
    else if (validation.state === "problems")
      blocked = `Fix the ${validation.problems.length === 1 ? "problem" : `${validation.problems.length} problems`} marked beside the conditions to run.`;
    else if (validation.state === "error") blocked = `The experiment could not be checked: ${validation.message}`;
  } else {
    summary = folderInputs.pending ? "Counting stacks…" : `${plural(folderInputs.stacks, "stack")} in ${plural(folderInputs.conditions, "folder")}`;
    if (!effectiveInput) blocked = "Choose the folder to analyse.";
    else if (!folderInputs.pending && !folderInputs.stacks) blocked = "The folder has no stacks or images to analyse.";
  }
  return { blocked, summary };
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
  const { manifestKind, draft, validation, folderInputs } = state;
  const counts = countDraft(draft);
  return {
    counts,
    ...readinessOf(state, counts),
    checking: !!manifestKind && validation.state === "checking",
    checklist: checklistOf(state),
    ignoredExtras: manifestKind && !usesExtras(manifestKind) ? counts.extras : 0,
    runCount: manifestKind ? counts.samples + counts.extras : folderInputs.stacks,
    runLabel: manifestKind ? "Run the experiment" : "Run the analysis",
  };
}
