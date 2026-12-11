import { useEffect, useRef } from "react";
import { Button, Notice, NoticeActions } from "@/components";
import { basename, dirname } from "@/lib/format";
import { type BlankAnswer, type BlankQuestion, conditionLine, questionLine } from "./blankQuestion";
import s from "./RunPanel.module.css";

/** The question's words, which describe each answer: a screen reader reads them with the focused button. */
const QUESTION = "run-blanks run-blanks-hint";

/** What using the files as blanks does: a folder run leaves them out; an experiment subtracts them, or leaves them out when its analysis takes no blank. */
export function blanksMeaning(experiment: boolean, blanksUsed: boolean): string {
  if (!experiment) return "left out of the samples";
  return blanksUsed ? "subtracted as their condition's background" : "left out of the run";
}

interface Props {
  question: BlankQuestion;
  /** What using them as blanks does (`blanksMeaning`), said in the question. */
  meaning: string;
  onAnswer: (choice: BlankAnswer) => void;
}

/**
 * Run's question about files that look like blanks (no-dye controls): blanks, or samples?
 * It lists the files and each condition's samples either way. Nothing is chosen for the
 * user: focus goes to "Keep as samples", unless the files are alone in a folder named
 * like a blank or are named just "control" beside other stacks, which the question says.
 */
export function BlanksQuestion({ question, meaning, onAnswer }: Props) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const one = question.files.length === 1;
  const suggested = question.suggestBlanks !== null;
  const blanks = (
    <Button key="blanks" size="sm" ref={suggested ? first : undefined} onClick={() => onAnswer("blanks")} aria-describedby={QUESTION}>
      {one ? "Use as a blank" : "Use as blanks"}
    </Button>
  );
  const samples = (
    <Button key="samples" size="sm" ref={suggested ? undefined : first} onClick={() => onAnswer("samples")} aria-describedby={QUESTION}>
      {one ? "Keep as a sample" : "Keep as samples"}
    </Button>
  );
  return (
    <Notice>
      <span id="run-blanks">{questionLine(question.files, question.conditions.length)}</span>{" "}
      <span id="run-blanks-hint">{suggested ? `Suggested: use ${one ? "it as a blank" : "them as blanks"}, as ${question.suggestBlanks}.` : "Blanks or samples? Nothing is assumed from a name."} {`As ${one ? "a blank, it is" : "blanks, they are"} ${meaning}.`}</span>
      <ul className={s.askList} aria-label="Files that look like blanks">
        {question.files.map((p) => (
          <li key={p}>{`${basename(dirname(p))}/${basename(p)}`}</li>
        ))}
      </ul>
      <ul className={s.askList} aria-label="Samples per condition">
        {question.conditions.map((c) => (
          <li key={c.condition}>{conditionLine(c)}</li>
        ))}
      </ul>
      <NoticeActions alert>{suggested ? [blanks, samples] : [samples, blanks]}</NoticeActions>
    </Notice>
  );
}
