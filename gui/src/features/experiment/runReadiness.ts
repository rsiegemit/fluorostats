import { type Analysis, type AnalysisId, type Imaging, ROLE } from "@/api/types";
import { referenceDepthUm } from "@/lib/aucWindows";
import { seriesVar } from "@/lib/color";
import { basename, listed } from "@/lib/format";
import { pyG } from "@/lib/windows";
import { isManifestAnalysis, usesExtras } from "./manifest";
import { draftColors } from "./draftColors";
import { type Counts, countDraft, type Draft } from "./model";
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
  /** The analysis, which runs on the experiment's conditions (`useAnalysisChoice`); null until the analyses are loaded. */
  sheetKind: AnalysisId | null;
  draft: Draft;
  validation: Validation;
  mapped: MappedProblem[];
  /** Why the command would refuse a typed setting (`settingProblems`). */
  settingProblems: string[];
  /** The first stack the run reads, and its z planes once read (null until then). */
  firstStack?: string | null;
  firstPlanes: number | null;
}

/** The stacks the server cannot read, by draft id. */
export const unreadableIds = (mapped: readonly MappedProblem[]) => mapped.filter((p) => p.unreadable).flatMap((p) => p.stackIds);

const fixSentence = (n: number) => `Fix the ${n === 1 ? "problem" : `${n} problems`} marked beside the conditions to run.`;

/** The files that cannot run, in one line: "A file cannot be read…", "2 files cannot be used…" (`unusable`). */
const unreadableSentence = (mapped: readonly MappedProblem[], draft: Draft) => {
  const named = (kind: "whole" | "blankless") => mapped.filter((p) => p[kind]).map((p) => draft.conditions.find((c) => c.id === p.conditionId)?.name.trim() || "a condition");
  const blankless = named("blankless");
  if (blankless.length) return `The blank of ${listed(blankless)} leaves no signal to normalise to: remove it to run.`;
  const whole = named("whole");
  // one verb for what the run does without them, as for files (r15 quant walk S14)
  if (whole.length) return `Nothing in ${listed(whole)} can be measured: leave ${whole.length === 1 ? "it" : "them"} out to run the rest.`;
  const n = unreadableIds(mapped).length;
  const verb = unusable(n, mapped.reduce((a, p) => a + (p.unfit ?? 0), 0));
  return n === 1 ? `A file ${verb}. Leave it out to run the rest.` : `${n} files ${verb}. Leave them out to run the rest.`;
};

/** No stack of any condition can be measured: the first condition's own sentence (its files and why), then the others. */
const nothingMeasurable = (mapped: readonly MappedProblem[], draft: Draft) => {
  const names = mapped.slice(1).map((p) => draft.conditions.find((c) => c.id === p.conditionId)?.name.trim() || "a condition");
  return names.length ? `${mapped[0]!.text} Nothing in ${listed(names)} can be measured either.` : mapped[0]!.text;
};

/** Why the conditions' names cannot name a run's groups: one without a name, or two alike; null when they can. */
function nameProblem(draft: Draft): string | null {
  const names = draft.conditions.filter((c) => c.stacks.length).map((c) => c.name.trim());
  if (names.some((n) => !n)) return "Name every condition to run.";
  return new Set(names).size < names.length ? "Two conditions share a name: rename one to run." : null;
}

/** Why the run cannot start yet (null when it can). */
function readinessOf({ analysis, sheetKind, draft, validation, mapped, settingProblems }: RunState, counts: Counts) {
  let blocked: string | null = null;
  if (!analysis || !sheetKind) blocked = "Loading the analyses…";
  else {
    if (!counts.conditions) blocked = "Add a condition with stacks first.";
    // every stack refused (one value throughout, unreadable): why, never "add stacks" (r13 ood L9)
    else if (!counts.samples && !counts.extras) blocked = mapped.length && mapped.every((p) => p.unreadable) ? nothingMeasurable(mapped, draft) : "Add stacks to a condition first.";
    else if (!usesExtras(sheetKind) && !counts.samples) blocked = "Every stack is marked extra: mark at least one as a sample to run.";
    // a folder analysis is not checked by the server before it runs: names it cannot tell apart are refused here
    else if (!isManifestAnalysis(analysis) && nameProblem(draft)) blocked = nameProblem(draft);
    else if (validation.state === "problems")
      // as many as the conditions show: missing files of one condition are one problem there
      blocked = fixSentence(mapped.length);
    else if (validation.state === "error") blocked = `The experiment could not be checked: ${validation.message}`;
    else if (mapped.length)
      // problems found before asking the server (files it cannot read, stacks without the channels asked for)
      blocked = mapped.every((p) => p.unreadable) ? unreadableSentence(mapped, draft) : fixSentence(mapped.length);
  }
  return { blocked: blocked ?? settingProblems[0] ?? null };
}

/**
 * A depth range that ends inside the slices a profile is normalised to: its AUC is the reference itself, the same for
 * every sample, so a run would compare nothing. Read from each sample's z-step (`imaging`, by path); null when every
 * range ends deeper, or no stack's depth is known.
 */
export function windowInReference(windows: unknown, imaging: ReadonlyMap<string, Imaging>, samples: readonly string[]): string | null {
  const ranges = (Array.isArray(windows) ? windows : []).filter((w): w is [number, number] => Array.isArray(w) && w.length === 2 && w.every((x) => typeof x === "number"));
  // the depth of each sample's last reference slice
  const reach = samples.flatMap((p) => {
    const im = imaging.get(p);
    return im && im.shape[1] > 1 ? [referenceDepthUm({ shape: im.shape, voxel_size_um: im.voxel_um })] : [];
  });
  if (!reach.length) return null;
  for (const [from, to] of ranges) {
    const inside = reach.filter((r) => to <= r);
    if (!inside.length) continue;
    const deepest = Math.max(...inside);
    const where = inside.length === reach.length ? "every stack" : `${inside.length} of ${reach.length} stacks`;
    return `The depth range ${pyG(from)}–${pyG(to)} µm ends inside the first slices each profile is normalised to (down to ${pyG(deepest)} µm in ${where}), so it would read the same for every sample: end it deeper than ${pyG(deepest)} µm.`;
  }
  return null;
}

/** A warning the run may go ahead despite: 2D coverage on an experiment whose first stack has several planes. */
function warningOf({ analysis, firstStack, firstPlanes }: RunState): string | null {
  if (analysis?.planes !== "2d" || !firstStack || !firstPlanes || firstPlanes < 2) return null;
  return `${basename(firstStack)} is a z-stack of ${firstPlanes} slices, and 2D coverage reads single-slice images: choose 3D network and coverage for z-stacks.`;
}

/** What to fix before running: each problem, with its condition, then a failed check. */
function checklistOf({ mapped, draft, validation }: RunState): ChecklistItem[] {
  const hex = draftColors(draft);
  const problems = mapped.map((p, i) => {
    const c = draft.conditions.find((x) => x.id === p.conditionId);
    return { key: `${i}-${p.text}`, text: p.text, condition: c ? { id: c.id, name: c.name, color: hex.get(c.id) || seriesVar(c.color) } : undefined };
  });
  return validation.state === "error" ? [...problems, { key: "error", text: validation.message }] : problems;
}

/** Before the run: one condition alone is summarised and never compared; else the conditions a test needs a second sample
    for (none with two: nothing is tested), else null. */
export const ONE_CONDITION = "One condition: each measure is summarised, nothing is compared.";

function designNoteOf(draft: Draft): string | null {
  const measured = draft.conditions.map((c) => ({ name: c.name.trim(), n: c.stacks.filter((st) => st.role === ROLE.primary).length })).filter((c) => c.n > 0);
  if (measured.length === 1) return ONE_CONDITION;
  if (measured.length < 2) return null;
  const single = measured.filter((c) => c.n === 1).map((c) => c.name);
  if (single.length === measured.length) return "No condition has two samples, so nothing can be tested: the run reports values only.";
  if (!single.length) return null;
  return single.length === 1 ? `${single[0]} has one sample, so it will not be tested.` : `${listed(single)} have one sample each, so they will not be tested.`;
}

/** Everything the run column and the sheet say about whether, and on what, the experiment can run. */
export function describeRun(state: RunState) {
  const { sheetKind, draft, validation } = state;
  const counts = countDraft(draft);
  // an analysis without extra fields runs its samples only (the marked stacks are left out)
  const extras = !!sheetKind && usesExtras(sheetKind);
  return {
    counts,
    ...readinessOf(state, counts),
    warning: warningOf(state),
    designNote: designNoteOf(draft),
    checking: !!sheetKind && validation.state === "checking",
    checklist: checklistOf(state),
    // conditions with no sample: the run drops them, so the footer names them and offers to remove them
    emptyConditions: draft.conditions.filter((c) => !c.stacks.some((st) => st.role === ROLE.primary)).map((c) => ({ id: c.id, name: c.name.trim() })),
    ignoredExtras: sheetKind && !extras ? counts.extras : 0,
    runCount: counts.samples + (extras ? counts.extras : 0),
    runLabel: "Run the experiment",
  };
}
