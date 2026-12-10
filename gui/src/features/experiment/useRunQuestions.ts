import { useState } from "react";
import type { SettingValues } from "@/components";
import type { BlankAnswer } from "./blankQuestion";
import { usesExtras } from "./manifest";
import type { Draft } from "./model";
import { flatStacks } from "./stackEdits";
import type { Experiment } from "./useExperiment";
import { useFirstSliceAsk } from "./SurfaceQuestion";
import { useImagingAsk } from "./ImagingQuestions";

/** Stacks that may be extra fields, still unanswered: Run asks once before counting them as samples. */
const openSuggestions = (ex: Experiment) => (ex.manifestKind && usesExtras(ex.manifestKind) ? ex.counts.suggestions : 0);

/** A condition with samples and no blank, among others that have one. */
export interface Unblanked {
  id: string;
  name: string;
}

/** The conditions a blank-subtracting run would leave unsubtracted beside subtracted ones (none when all or none have a blank). */
export function unblanked(draft: Draft, blanksUsed: boolean): Unblanked[] {
  if (!blanksUsed) return [];
  const measured = draft.conditions.filter((c) => c.stacks.some((st) => st.role === "primary"));
  const without = measured.filter((c) => !c.blanks.length);
  return without.length && without.length < measured.length ? without.map((c) => ({ id: c.id, name: c.name })) : [];
}

type Step = "extras" | "blanks" | "channels" | "time" | "calibration" | "noBlank" | "surface";
const ORDER: readonly Step[] = ["extras", "blanks", "channels", "time", "calibration", "noBlank", "surface"];

/**
 * The questions Run asks before it starts, one at a time: possible extra fields, files that
 * look like blanks, stacks whose channel names show no live or dead dye (kept out of the
 * statistics as extra fields unless the user runs them anyway), conditions without a blank beside conditions with one, then
 * depth taken from the first slice of stacks that seem to start above the gel (asked once for those stacks). Run (and ⌘R, which
 * presses it) goes through the same questions. Files that look like blanks are never taken for
 * blanks or samples without an answer, and that answer holds for those files until they change;
 * the other questions are asked at every run.
 */
export function useRunQuestions(ex: Experiment) {
  const extras = openSuggestions(ex);
  const blanks = ex.blankAsk;
  const odd = ex.manifestKind ? (ex.oddChannels ?? []) : [];
  const noBlank = ex.manifestKind ? unblanked(ex.draft, ex.blanksUsed) : [];
  const [step, setStep] = useState<Step | null>(null);
  const [answer, setAnswer] = useState<{ key: string; choice: BlankAnswer } | null>(null);
  const answered = blanks && answer?.key === blanks.key ? answer.choice : null;
  const firstSlice = useFirstSliceAsk(ex);
  const imaging = useImagingAsk(ex);

  const due: Record<Step, boolean> = { extras: extras > 0, blanks: !!blanks && !answered, channels: odd.length > 0, time: imaging.due.time, calibration: imaging.due.calibration, noBlank: noBlank.length > 0, surface: firstSlice.due };
  const go = (choice: BlankAnswer | null, set: SettingValues = {}) => {
    setStep(null);
    // a folder run leaves the files chosen as blanks out of its samples (--leave-out)
    void ex.run(!ex.manifestKind && blanks && choice === "blanks" ? blanks.files : [], set);
  };
  /** The next question after `from` (from the first when null), or the run when none is left. */
  const next = (from: Step | null, set: SettingValues = {}) => {
    const ahead = ORDER.slice(from ? ORDER.indexOf(from) + 1 : 0).find((s) => due[s]);
    return ahead ? setStep(ahead) : go(answered, set);
  };
  // Run pressed again while a question shows: past the extra fields it runs anyway; the others wait for their answer
  const press = () => (step === "extras" ? next("extras") : step && due[step] ? undefined : next(null));

  const answerBlanks = (choice: BlankAnswer) => {
    if (!blanks) return;
    setAnswer({ key: blanks.key, choice });
    // a folder analysis (on a folder, or on the experiment's conditions) leaves them out as blanks (`--leave-out`) and runs
    if (!ex.manifestKind) return go(choice);
    if (choice === "samples") return next("blanks");
    // an experiment's stacks become their condition's blanks, or leave the run when the analysis takes none; Run then runs what is left
    const files = new Set(blanks.files);
    const ids = flatStacks(ex.draft).flatMap(({ stack }) => (files.has(stack.path) ? [stack.id] : []));
    ex.dispatch(ex.blanksUsed ? { type: "stacksToBlanks", paths: blanks.files } : { type: "removeStacks", stackIds: ids });
    setStep(null);
  };

  const markExtras = () => {
    ex.dispatch({ type: "acceptSuggestions" });
    setStep(null);
  };

  // kept out of the statistics as extra fields: still measured and listed, so the run says what was set aside
  const keepOutOdd = () => {
    ex.dispatch({ type: "setRoles", stackIds: odd.map((o) => o.stackId), role: "aux" });
    setStep(null);
  };

  // detecting closes the question (Run then runs with the surface detected); running from the first slice is not asked again
  const surface = { n: firstSlice.n, onDetect: () => firstSlice.detect(() => setStep(null)), onRun: () => firstSlice.accept(() => next("surface")) };

  const shown = step && due[step] ? step : null;
  return {
    shown,
    press,
    extras: { n: extras, onMark: markExtras, onRun: () => next("extras") },
    blanks: blanks && { question: blanks, onAnswer: answerBlanks },
    channels: { odd, onKeepOut: keepOutOdd, onRun: () => next("channels") },
    noBlank: { conditions: noBlank, onRun: () => next("noBlank"), onClose: () => setStep(null) },
    surface,
    time: imaging.time((set) => next("time", set)),
    calibration: imaging.calibration((set) => next("calibration", set)),
  };
}
