import clsx from "clsx";
import { useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { ICON } from "@/components/icon";
import { Popover } from "@/components";
import { basename } from "@/lib/format";
import type { Action, Condition } from "./model";
import { Thumb } from "./Thumb";
import s from "./ConditionRow.module.css";

interface BlankLineProps {
  condition: Condition;
  dispatch: (a: Action) => void;
  channel: number;
  /** A library stack is being dragged over the line. */
  over: boolean;
  /** Drop handlers: a library stack dropped here becomes the blank. */
  drop: object;
  onChoose: () => void;
}

/** "Blank", its thumbnail and file name; the name opens a menu to choose or remove blanks. */
export function BlankLine({ condition: c, dispatch, channel, over, drop, onChoose }: BlankLineProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = c.blanks.length === 0 ? "None" : c.blanks.length === 1 ? basename(c.blanks[0]!) : `${c.blanks.length} blanks`;
  return (
    <div className={clsx(s.blankLine, over && s.blankOver)} {...drop}>
      <span className={s.blankLabel}>Blank</span>
      {c.blanks.length > 0 && <Thumb path={c.blanks[0]!} channel={channel} size="row" />}
      <button ref={trigger} type="button" className={s.blankPick} aria-haspopup="dialog" aria-expanded={open} aria-label={`Blank of ${c.name || "this condition"}: ${label}`} onClick={() => setOpen(!open)}>
        <span>{label}</span>
        <ChevronDown {...ICON} aria-hidden="true" />
      </button>
      {open && (
        <Popover anchor={trigger} onClose={() => setOpen(false)} label={`Blank of ${c.name || "this condition"}`} className={s.blankMenu}>
          {c.blanks.map((b) => (
            <span key={b} className={s.blankItem} title={b}>
              <span className={s.blankName}>{basename(b)}</span>
              <button type="button" className={s.blankRemove} aria-label={`Remove blank ${basename(b)}`} onClick={() => dispatch({ type: "removeBlank", id: c.id, path: b })}>
                <X {...ICON} aria-hidden="true" />
              </button>
            </span>
          ))}
          <button
            type="button"
            className={s.blankChoose}
            onClick={() => {
              setOpen(false);
              onChoose();
            }}
          >
            {c.blanks.length ? "Add another blank…" : "Choose a blank…"}
          </button>
          {c.blanks.length > 0 && (
            <button
              type="button"
              className={s.blankChoose}
              onClick={() => {
                setOpen(false);
                dispatch({ type: "blanksToAll", id: c.id });
              }}
            >
              {c.blanks.length === 1 ? "Use this blank for every condition" : "Use these blanks for every condition"}
            </button>
          )}
        </Popover>
      )}
    </div>
  );
}
