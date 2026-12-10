import clsx from "clsx";
import { Trash2 } from "lucide-react";
import { ICON } from "@/components/icon";
import { IconButton, Notice } from "@/components";
import { BlankLine } from "./BlankLine";
import { ColorDot } from "./ColorDot";
import { type Action, type Condition, conditionSummary } from "./model";
import type { MappedProblem } from "./problems";
import { unreadableSentence } from "./unreadable";
import s from "./ConditionRow.module.css";

export interface HeaderProps {
  condition: Condition;
  isControl: boolean;
  dispatch: (a: Action) => void;
  problems: MappedProblem[];
  usesBlanks: boolean;
  usesExtras: boolean;
  /** The analysis draws each condition in its colour (the manifest group's `color`), so it can be chosen. */
  colorable: boolean;
  channel: number;
  blankOver: boolean;
  blankDrop: object;
  onChooseBlank: () => void;
  /** The condition's stacks the server cannot read, with why. */
  unreadable: ReadonlyMap<string, string>;
}

/** The id of a condition's note on its unreadable files (each such tile is described by it). */
export const unreadableNoteId = (conditionId: string) => `unreadable-${conditionId}`;

/** The condition's colour dot, its name and how many stacks it has, its blank, and what is wrong with it. */
export function ConditionHeader(p: HeaderProps) {
  const { condition: c, dispatch } = p;
  return (
    <div className={s.header}>
      <div className={s.nameLine}>
        <ColorDot condition={c} dispatch={dispatch} colorable={p.colorable} />
        <input
          className={clsx(s.name, !c.name.trim() && s.invalid)}
          value={c.name}
          placeholder="Name this condition"
          aria-label={c.name.trim() ? `Name of ${c.name}` : "Condition name"}
          aria-invalid={!c.name.trim() || undefined}
          spellCheck={false}
          onChange={(ev) => dispatch({ type: "renameCondition", id: c.id, name: ev.target.value })}
        />
        <IconButton
          size="sm"
          className={s.remove}
          label={`Remove ${c.name || "this condition"}`}
          icon={<Trash2 {...ICON} />}
          onClick={() => dispatch({ type: "removeCondition", id: c.id })}
        />
      </div>
      <p className={s.summary}>{conditionSummary(c, p.isControl, { blanks: p.usesBlanks, extras: p.usesExtras })}</p>
      {p.usesBlanks && <BlankLine condition={c} dispatch={dispatch} channel={p.channel} over={p.blankOver} drop={p.blankDrop} onChoose={p.onChooseBlank} />}
      <Problems {...p} />
    </div>
  );
}

/** Each problem as one sentence after a warning mark, with its one action. */
function Problems({ condition: c, problems, usesBlanks, usesExtras, onChooseBlank, unreadable }: HeaderProps) {
  const suggested = usesExtras ? c.stacks.filter((st) => st.suggestion) : [];
  const cantRead = unreadableSentence(unreadable);
  return (
    <>
      {usesBlanks && !c.blanks.length && (
        <Notice>
          No blank, so no background is subtracted.{" "}
          <button type="button" className={s.link} onClick={onChooseBlank}>
            Choose a blank
          </button>
        </Notice>
      )}
      {problems.map((p) => (
        <Notice key={p.text}>
          <span title={p.missing?.join("\n")}>{p.text}</span>
        </Notice>
      ))}
      {cantRead && (
        <Notice>
          <span id={unreadableNoteId(c.id)}>{cantRead}</span>
        </Notice>
      )}
      {suggested.length > 0 && <Notice>{extrasLine(suggested.length)}</Notice>}
    </>
  );
}

/** One line for the stacks that may be extra fields; each tile carries its own question. */
export const extrasLine = (n: number) => (n === 1 ? "One possible extra field" : `${n} possible extra fields`);
