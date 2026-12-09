import { useRef, useState } from "react";
import { Button, Popover } from "@/components";
import s from "./ConditionRow.module.css";

interface SuggestionMarkProps {
  /** The stack's name. */
  name: string;
  /** The question about it, e.g. "second field of dextran 1?". */
  suggestion: string;
  onMark: () => void;
  onKeep: () => void;
}

/** A small amber mark on a tile that may be an extra field: it opens the question with its two answers. */
export function SuggestionMark({ name, suggestion, onMark, onKeep }: SuggestionMarkProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const answer = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const question = `${name}: ${suggestion}`;
  return (
    <>
      <button ref={anchor} type="button" className={s.suggest} aria-label={question} aria-expanded={open} title={question} onClick={() => setOpen(!open)}>
        {/* the same filled mark as a Notice's warning */}
        <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M7 1.2 13.2 12.4H.8Z" fill="currentColor" />
          <path d="M7 5.2v3.4" stroke="var(--bg)" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="7" cy="10.4" r=".85" fill="var(--bg)" />
        </svg>
      </button>
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} label={`Is ${name} an extra field?`} className={s.suggestPanel}>
          <p className={s.suggestText}>{question.charAt(0).toUpperCase() + question.slice(1)}</p>
          <div className={s.suggestActions}>
            <Button size="sm" onClick={answer(onMark)}>
              Mark extra field
            </Button>
            <Button size="sm" variant="quiet" onClick={answer(onKeep)}>
              Keep
            </Button>
          </div>
        </Popover>
      )}
    </>
  );
}
