import { useRef, useState } from "react";
import { Button, Popover, Tooltip, WarnMark } from "@/components";
import { ICON_SM } from "@/components/icon";
import { EXTRA_FIELD_MEANING } from "./model";
import s from "./SuggestionMark.module.css";

interface SuggestionMarkProps {
  /** The stack's name. */
  name: string;
  /** The question about it, e.g. "second field of dextran 1?". */
  suggestion: string;
  onMark: () => void;
  onKeep: () => void;
  onLeaveOut: () => void;
}

/** A small amber mark on a tile that may be an extra field: it opens the question with its two answers. */
export function SuggestionMark({ name, suggestion, onMark, onKeep, onLeaveOut }: SuggestionMarkProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const answer = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const question = `${name}: ${suggestion}`;
  return (
    <>
      {/* the question shows on hover and focus, in the app's tooltip, before the mark is clicked */}
      <Tooltip content={open ? null : question}>
        <button ref={anchor} type="button" className={s.suggest} aria-label={question} aria-expanded={open} onClick={() => setOpen(!open)}>
          {/* the same filled mark as a Notice's warning */}
          <WarnMark size={ICON_SM.size} />
        </button>
      </Tooltip>
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} label={`Is ${name} an extra field?`} className={s.suggestPanel}>
          <p className={s.suggestText}>{question}</p>
          <p className={s.suggestHint}>{EXTRA_FIELD_MEANING}</p>
          <div className={s.suggestActions}>
            <Button size="sm" onClick={answer(onMark)}>
              Mark extra field
            </Button>
            <Button size="sm" variant="quiet" onClick={answer(onKeep)}>
              Keep as a sample
            </Button>
            <Button size="sm" variant="quiet" onClick={answer(onLeaveOut)}>
              Leave out
            </Button>
          </div>
        </Popover>
      )}
    </>
  );
}
