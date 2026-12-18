import { useEffect, useState } from "react";
import { ROLE } from "@/api/types";
import type { SettingValues } from "@/components";
import type { BlankAnswer } from "./blankQuestion";
import { duplicatePaths } from "./Duplicates";
import { flatStacks } from "./stackEdits";
import type { Experiment } from "./useExperiment";
import { channelsPhrase, NO_DYE_WHY, type OddChannels } from "./useChannelCheck";
import { LABELS_WHY } from "@/lib/copy";

/** The experiment's stacks named like label images or masks (marked by the fill): Run asks whether to measure them. */
const labelFiles = (ex: Experiment): string[] => flatStacks(ex.draft).flatMap(({ stack }) => (stack.labels ? [stack.path] : []));
import { useFirstSliceAsk } from "./SurfaceQuestion";
import { useImagingAsk } from "./ImagingQuestions";
import type { Draft } from "./draft";

/** Stacks that may be extra fields, still unanswered: Run asks once before counting them as samples. */
const openSuggestions = (ex: Experiment) => (ex.sheetKind ? ex.counts.suggestions : 0);

/** A condition with samples and no blank, among others that have one. */
export interface Unblanked {
  id: string;
  name: string;
}

/** The conditions a blank-subtracting run would leave unsubtracted beside subtracted ones (none when all or none have a blank). */
export function unblanked(draft: Draft, blanksUsed: boolean): Unblanked[] {
  if (!blanksUsed) return [];
  const measured = draft.conditions.filter((c) => c.stacks.some((st) => st.role === ROLE.primary));
  const without = measured.filter((c) => !c.blanks.length);
  return without.length && without.length < measured.length ? without.map((c) => ({ id: c.id, name: c.name })) : [];
}

/** The ids of the draft's stacks at `paths`. */
function stackIdsAt(draft: Draft, paths: readonly string[]): string[] {
  const set = new Set(paths);
  return flatStacks(draft).flatMap(({ stack }) => (set.has(stack.path) ? [stack.id] : []));
}

/** Why Run's questions left stacks out, for the run's record: a label image or mask (`LABELS_WHY`), a blank for an analysis that takes none. */
const BLANK_WHY = "named like a blank (no-dye) stack, and this analysis takes no blank";

/** `why` for each of the draft's stacks at `paths`, by id. */
const reasons = (draft: Draft, paths: readonly string[], why: string) => Object.fromEntries(stackIdsAt(draft, paths).map((id) => [id, why]));

/** Run's answer about the label images. Left out: they leave the experiment (recorded as left out, so the question has
    none left to ask). Measured: they count as samples in this run only. */
function labelAnswerer(ex: Experiment, labels: readonly string[], next: (from: Step) => void, goOn: (from: Step) => void) {
  return (out: boolean) => {
    if (!out) return next("labels");
    ex.dispatch({ type: "removeStacks", stackIds: stackIdsAt(ex.draft, labels), why: reasons(ex.draft, labels, LABELS_WHY) });
    return goOn("labels");
  };
}

/** The stacks on other stains left out of the run, with why: a stack whose channel names show neither dye has no live
    and dead channel to measure (a nuclear stain left for one is refused), so measured as an extra field it would stop the run. */
const leaveOutNoDye = (odd: readonly OddChannels[]) => {
  const ids = odd.map((o) => o.stackId);
  return { type: "removeStacks" as const, stackIds: ids, why: Object.fromEntries(ids.map((id) => [id, NO_DYE_WHY])) };
};

/** Go on (`onResume`) from a question whose answer changed the experiment once that change is in and checked: asking
    the next question, or running, with the old experiment would drop it, and a change that leaves something to fix
    (a condition with no samples left) stops there, Run saying why. `check`: the experiment's check, as this render has it. */
function useGoOn(setStep: (step: Step | null) => void, check: { checking: boolean; blocked: string | null }, onResume: (from: Step) => void) {
  // `settled`: a render has passed since the change, so a check it started shows as `checking`
  const [resume, setResume] = useState<{ from: Step; settled: boolean } | null>(null);
  useEffect(() => {
    if (!resume) return;
    if (check.blocked) return setResume(null);
    if (check.checking) return;
    if (!resume.settled) {
      const t = window.setTimeout(() => setResume((r) => r && { ...r, settled: true }), 0);
      return () => window.clearTimeout(t);
    }
    setResume(null);
    onResume(resume.from);
    // this render's `onResume` carries the change; nothing else starts it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume, check.checking, check.blocked]);
  return (from: Step) => {
    setStep(null);
    setResume({ from, settled: false });
  };
}

/** Run's question about channels no name says (r15 ood L22): the answer sets them for the run, then `then` goes on. */
const rolesQuestion = (ex: Experiment, then: () => void) =>
  ex.channelAsk && {
    ask: ex.channelAsk,
    onAnswer: (set: Record<string, number>) => {
      Object.entries(set).forEach(([name, v]) => ex.setSetting(name, v));
      then();
    },
  };

/** Files that look like blanks among the copies (a blank copied into each condition): which are blanks comes before
    which copy to keep, so that question is asked first, before Run is pressed. */
function blanksAmongCopies(ex: Experiment): boolean {
  const copies = new Set(duplicatePaths(ex.duplicateQuestion));
  return ex.duplicateQuestion.open && !!ex.blankAsk?.files.some((p) => copies.has(p));
}

type Step = "planes" | "labels" | "extras" | "blanks" | "channels" | "roles" | "time" | "calibration" | "noBlank" | "surface";
const ORDER: readonly Step[] = ["planes", "labels", "extras", "blanks", "channels", "roles", "time", "calibration", "noBlank", "surface"];

/** What each question is about, in a few words, for the footer's "Run asks 2 questions first (extra fields, …)". */
const TOPICS: Record<Step, string> = {
  planes: "z-slices or channels",
  labels: "label images",
  extras: "extra fields",
  blanks: "files named like blanks",
  channels: "stacks on other channels",
  roles: "which channel to measure",
  time: "time points",
  calibration: "pixel size",
  noBlank: "conditions without a blank",
  surface: "stacks above the sample",
};

/** All Run will ask when pressed (it never says "Ready" before them), with what they are about. A question that is the only
    one says which stacks it is about (`channels`), so the footer's one line is the whole matter. */
const countsOf = (due: Record<Step, boolean>, zOnly: boolean, channels: string) => {
  const steps = ORDER.filter((st) => due[st]);
  return {
    due: steps.length,
    topics: steps.map((st) => (st === "calibration" && zOnly ? "z-step" : st === "channels" && steps.length === 1 ? channels : TOPICS[st])),
  };
};

/** The questions shown since Run was pressed, in order, so "Question 2 of 3" counts on while answers change the experiment:
    which one shows of all this Run asks (those shown so far and those still due); `reset` at a new Run or the run. */
function useQuestionOrder() {
  const [seen, setSeen] = useState<Step[]>([]);
  return {
    reset: () => setSeen([]),
    of: (shown: Step | null, due: Record<Step, boolean>) => {
      if (!shown) return null;
      const counted = seen.includes(shown) ? seen : [...seen, shown];
      if (counted !== seen) setSeen(counted);
      return { at: counted.indexOf(shown) + 1, total: counted.length + ORDER.filter((st) => due[st] && !counted.includes(st)).length };
    },
  };
}

/**
 * The questions Run asks before it starts, one at a time: files named like label images or masks
 * (left out, or measured as samples: asked at every run, never decided silently), possible extra fields, files that
 * look like blanks, stacks whose channel names show no live or dead dye (left out of the run,
 * with why, unless the user counts them anyway), conditions without a blank beside conditions with one, then
 * depth taken from the first slice of stacks that seem to start above the sample (asked once for those stacks). Run (and ⌘R, which
 * presses it) goes through the same questions. Files that look like blanks are never taken for
 * blanks or samples without an answer, and that answer holds for those files until they change;
 * the other questions are asked at every run. An answer that changes the experiment (marking extra fields, taking
 * files as blanks, leaving stacks out) goes on to the next question, or the run, once the change is in: one Run, however
 * many questions.
 */
export function useRunQuestions(ex: Experiment) {
  const extras = openSuggestions(ex);
  const blanks = ex.blankAsk;
  const odd = ex.manifestKind ? (ex.oddChannels ?? []) : [];
  const noBlank = ex.manifestKind ? unblanked(ex.draft, ex.blanksUsed) : [];
  const [step, setStep] = useState<Step | null>(null);
  const order = useQuestionOrder();
  const [answer, setAnswer] = useState<{ key: string; choice: BlankAnswer } | null>(null);
  const labels = labelFiles(ex);
  const answered = blanks && answer?.key === blanks.key ? answer.choice : null;
  const firstSlice = useFirstSliceAsk(ex);
  const imaging = useImagingAsk(ex);
  const goOn = useGoOn(setStep, { checking: ex.checking, blocked: ex.blocked }, (from) => next(from));
  const due: Record<Step, boolean> = { planes: imaging.due.planes, labels: labels.length > 0, extras: extras > 0, blanks: !!blanks && !answered, channels: odd.length > 0, roles: !!ex.channelAsk, time: imaging.due.time, calibration: imaging.due.calibration, noBlank: noBlank.length > 0, surface: firstSlice.due };
  const go = (choice: BlankAnswer | null, set: SettingValues = {}) => {
    setStep(null);
    // a folder analysis's run leaves the files chosen as blanks out of its samples (--leave-out); settings a question
    // just set go with it
    void ex.run(!ex.manifestKind && blanks && choice === "blanks" ? blanks.files : [], { ...imaging.remembered, ...set });
  };
  /** The next question after `from` (from the first when null), or the run when none is left. */
  const next = (from: Step | null, set: SettingValues = {}, choice: BlankAnswer | null = answered) => {
    const ahead = ORDER.slice(from ? ORDER.indexOf(from) + 1 : 0).find((s) => due[s]);
    return ahead ? setStep(ahead) : go(choice, set);
  };
  // Run pressed again while a question shows: past the extra fields it runs anyway; the others wait for their answer
  const press = () => {
    if (step === "extras") return next("extras");
    if (step && due[step]) return undefined;
    order.reset();
    return next(null);
  };
  const answerBlanks = (choice: BlankAnswer) => {
    if (!blanks) return;
    // asked before Run was pressed (the files are among the copies): the answer changes the experiment, and never runs
    const pressed = step === "blanks";
    setAnswer({ key: blanks.key, choice });
    // a folder analysis (on a folder, or on the experiment's conditions) leaves them out as blanks (`--leave-out`), then
    // asks the questions after this one (the pixel size: "Question 1 of 2" ran at once), then runs
    if (!ex.manifestKind) return pressed ? next("blanks", {}, choice) : undefined;
    if (choice === "samples") return pressed ? next("blanks") : undefined;
    // an experiment's stacks become their condition's blanks, or leave the run when the analysis takes none; Run then runs what is left
    ex.dispatch(ex.blanksUsed ? { type: "stacksToBlanks", paths: blanks.files } : { type: "removeStacks", stackIds: stackIdsAt(ex.draft, blanks.files), why: reasons(ex.draft, blanks.files, BLANK_WHY) });
    if (pressed) goOn("blanks");
  };
  const answerLabels = labelAnswerer(ex, labels, next, goOn);
  const markExtras = () => (ex.dispatch({ type: "acceptSuggestions" }), goOn("extras"));
  const keepOutOdd = () => (ex.dispatch(leaveOutNoDye(odd)), goOn("channels"));
  // detecting goes on with the surface detected; running from the first slice is not asked again
  const surface = { n: firstSlice.n, onDetect: () => firstSlice.detect(() => goOn("surface")), onRun: () => firstSlice.accept(() => next("surface")) };

  const shown = step && due[step] ? step : due.planes ? "planes" : due.blanks && blanksAmongCopies(ex) ? "blanks" : null;
  return {
    shown,
    of: order.of(shown, due),
    aside: !ex.manifestKind && blanks && answered === "blanks" ? blanks.files : [], // left out as blanks: no copies to ask about
    // files that lack only the z-step (their `missing_axes`) are asked for it, not for a pixel size
    ...countsOf(due, imaging.zOnly, odd.length ? channelsPhrase(odd) : TOPICS.channels),
    press,
    labels: { files: labels, onLeaveOut: () => answerLabels(true), onMeasure: () => answerLabels(false) },
    // the files named like blanks, their question still unanswered: never counted as samples by this one (r14 walk-1 M-j)
    extras: { n: extras, blankNamed: due.blanks && blanks ? blanks.files : [], onMark: markExtras, onRun: () => next("extras") },
    blanks: blanks && { question: blanks, onAnswer: answerBlanks },
    // keeping them all out would leave nothing to count: then counting them is the answer offered first
    channels: { odd, all: odd.length >= flatStacks(ex.draft).filter(({ stack }) => stack.role === ROLE.primary).length, onKeepOut: keepOutOdd, onRun: () => next("channels") },
    roles: rolesQuestion(ex, () => goOn("roles")), noBlank: { conditions: noBlank, onRun: () => next("noBlank"), onClose: () => setStep(null) },
    surface,
    // an answer changes the settings: the checks it starts settle first, so the questions they raise are never skipped
    time: imaging.time(() => goOn("time"), () => setStep(null)),
    calibration: imaging.calibration(() => goOn("calibration")),
    planes: imaging.planes(() => (step === "planes" ? goOn("planes") : setStep(null))),
  };
}
