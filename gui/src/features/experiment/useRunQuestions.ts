import { useState } from "react";
import type { BlankAnswer } from "./blankQuestion";
import { usesExtras } from "./manifest";
import { flatStacks } from "./stackEdits";
import type { Experiment } from "./useExperiment";

/** Stacks that may be extra fields, still unanswered: Run asks once before counting them as samples. */
const openSuggestions = (ex: Experiment) => (ex.manifestKind && usesExtras(ex.manifestKind) ? ex.counts.suggestions : 0);

/**
 * The questions Run asks before it starts, one at a time: possible extra fields, then files
 * that look like blanks. Run (and ⌘R, which presses it) goes through the same questions.
 * Files that look like blanks are never taken for blanks or samples without an answer; the
 * answer holds for those files until they change.
 */
export function useRunQuestions(ex: Experiment) {
  const extras = openSuggestions(ex);
  const blanks = ex.blankAsk;
  const [step, setStep] = useState<"extras" | "blanks" | "surface" | null>(null);
  const [answer, setAnswer] = useState<{ key: string; choice: BlankAnswer } | null>(null);
  const answered = blanks && answer?.key === blanks.key ? answer.choice : null;
  // depth from the first slice of stacks that seem to start above the gel: asked once for those stacks
  const above = ex.aboveGel ?? [];
  const aboveKey = above.join("\n");
  const [firstSliceOk, setFirstSliceOk] = useState<string | null>(null);
  const askSurface = above.length > 0 && firstSliceOk !== aboveKey;

  const go = (choice: BlankAnswer | null) => {
    if (askSurface) return setStep("surface");
    setStep(null);
    // a folder run leaves the files chosen as blanks out of its samples (--leave-out)
    void ex.run(!ex.manifestKind && blanks && choice === "blanks" ? blanks.files : []);
  };
  const afterExtras = () => (blanks && !answered ? setStep("blanks") : go(answered));
  const press = () => (extras && step !== "extras" ? setStep("extras") : afterExtras());

  const answerBlanks = (choice: BlankAnswer) => {
    if (!blanks) return;
    setAnswer({ key: blanks.key, choice });
    if (!ex.manifestKind || choice === "samples") return go(choice);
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

  const surface = {
    n: above.length,
    // the setting changes and the question closes: Run then runs with the surface detected
    onDetect: () => {
      ex.setSetting("surface", "detect");
      setStep(null);
    },
    onRun: () => {
      setFirstSliceOk(aboveKey);
      setStep(null);
      void ex.run([]);
    },
  };

  const shown = step === "extras" && extras > 0 ? "extras" : step === "blanks" && blanks && !answered ? "blanks" : step === "surface" && askSurface ? "surface" : null;
  return {
    shown,
    press,
    extras: { n: extras, onMark: markExtras, onRun: afterExtras },
    blanks: blanks && { question: blanks, onAnswer: answerBlanks },
    surface,
  };
}
