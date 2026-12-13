import clsx from "clsx";
import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ICON } from "@/components/icon";
import { Popover } from "@/components";
import { basename, dirname } from "@/lib/format";
import type { Action } from "./model";
import s from "./ConditionRow.module.css";
import bl from "./BlankLine.module.css";
import type { Condition } from "./draft";

interface BlankLineProps {
  condition: Condition;
  /** Every blank of the experiment (`experimentBlanks`): the ones this condition may take. */
  pool: readonly string[];
  dispatch: (a: Action) => void;
  /** A library stack is being dragged over the line. */
  over: boolean;
  /** Drop handlers: a library stack dropped here becomes the blank. */
  drop: object;
  onChoose: () => void;
}

/** The blanks by name, with their folder when the names alone are alike ("4h/blank.tif" and "72h/blank.tif"). */
const namesOf = (paths: readonly string[]) => {
  const names = paths.map(basename);
  return new Set(names).size < names.length ? paths.map((p) => `${basename(dirname(p))}/${basename(p)}`) : names;
};

/** "Blank", its thumbnail and file name; the name opens a chooser: a box per blank of the experiment, ticked for the
    ones this condition subtracts, another chosen from disk, and this choice for every condition. */
export function BlankLine({ condition: c, pool, dispatch, over, drop, onChoose }: BlankLineProps) {
  const [shown, setShown] = useState<string[] | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = c.blanks.length === 0 ? "None" : c.blanks.length === 1 ? basename(c.blanks[0]!) : `${c.blanks.length} blanks`;
  const name = c.name || "this condition";
  // the boxes stay put while it is open: one unticked is still there to tick again
  const open = () => setShown([...new Set([...pool, ...c.blanks])]);
  const close = () => setShown(null);
  const names = namesOf(shown ?? []);
  return (
    <div className={clsx(s.blankLine, over && bl.blankOver)} {...drop}>
      <span className={bl.blankLabel}>Blank</span>
      {/* no picture of the blank: a no-dye image at row size reads as a dark smudge; its name says which it is */}
      <button ref={trigger} type="button" className={bl.blankPick} aria-haspopup="dialog" aria-expanded={!!shown} aria-label={`Blank of ${name}: ${label}`} onClick={() => (shown ? close() : open())}>
        <span>{label}</span>
        <ChevronDown {...ICON} aria-hidden="true" />
      </button>
      {shown && (
        <Popover anchor={trigger} onClose={close} label={`Blank of ${name}`} className={bl.blankMenu}>
          {shown.length > 0 && (
            <fieldset className={bl.blankSet}>
              <legend className={bl.blankLegend}>{`Subtracted from ${name}`}</legend>
              {shown.map((b, i) => (
                <label key={b} className={bl.blankItem} title={b}>
                  <input
                    type="checkbox"
                    checked={c.blanks.includes(b)}
                    onChange={(ev) => dispatch(ev.target.checked ? { type: "addBlank", id: c.id, path: b } : { type: "removeBlank", id: c.id, path: b })}
                  />
                  <span className={bl.blankName}>{names[i]}</span>
                </label>
              ))}
            </fieldset>
          )}
          <button
            type="button"
            className={bl.blankChoose}
            onClick={() => {
              close();
              onChoose();
            }}
          >
            {shown.length ? "Add another blank…" : "Choose a blank…"}
          </button>
          {c.blanks.length > 0 && (
            <button
              type="button"
              className={bl.blankChoose}
              onClick={() => {
                close();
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
