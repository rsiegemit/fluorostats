import clsx from "clsx";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { IconButton, Notice } from "@/components";
import { SERIES_COUNT, seriesVar } from "@/lib/color";
import { BlankLine } from "./BlankLine";
import { type Action, type Condition, conditionSummary, stackName } from "./model";
import type { MappedProblem } from "./problems";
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
}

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
          aria-label="Condition name"
          aria-invalid={!c.name.trim() || undefined}
          spellCheck={false}
          onChange={(ev) => dispatch({ type: "renameCondition", id: c.id, name: ev.target.value })}
        />
        <IconButton
          size="sm"
          className={s.remove}
          label={`Remove ${c.name || "this condition"}`}
          icon={<Trash2 size={14} strokeWidth={1.75} />}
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
function Problems({ condition: c, dispatch, problems, usesBlanks, usesExtras, onChooseBlank }: HeaderProps) {
  const suggested = usesExtras ? c.stacks.filter((st) => st.suggestion) : [];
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
        <Notice key={p.text}>{p.text}</Notice>
      ))}
      {suggested.map((st) => (
        <Notice key={st.id}>
          {stackName(st)} {st.suggestion}
          <span className={s.actions}>
            <button type="button" className={s.link} onClick={() => dispatch({ type: "setRole", id: c.id, stackId: st.id, role: "aux" })}>
              Mark as extra field
            </button>
            <button type="button" className={s.link} onClick={() => dispatch({ type: "dismissSuggestion", id: c.id, stackId: st.id })}>
              Keep it
            </button>
          </span>
        </Notice>
      ))}
    </>
  );
}

/** The condition's colour: a dot, or (when the analysis draws conditions in their colours) a choice of the series. */
function ColorDot({ condition: c, dispatch, colorable }: { condition: Condition; dispatch: (a: Action) => void; colorable: boolean }) {
  const [open, setOpen] = useState(false);
  if (!colorable) return <span className={s.dot} style={{ background: seriesVar(c.color) }} aria-hidden="true" />;
  const label = `Colour of ${c.name || "this condition"}`;
  return (
    <span className={s.colorPick}>
      <button type="button" className={clsx(s.dot, s.dotButton)} style={{ background: seriesVar(c.color) }} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <span className={s.colors} role="radiogroup" aria-label={label} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          {Array.from({ length: SERIES_COUNT }, (_, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={c.color === i}
              aria-label={`Colour ${i + 1}`}
              className={clsx(s.dot, s.dotButton, s.swatch, c.color === i && s.swatchOn)}
              style={{ background: seriesVar(i) }}
              onClick={() => {
                dispatch({ type: "setColor", id: c.id, color: i });
                setOpen(false);
              }}
            />
          ))}
        </span>
      )}
    </span>
  );
}
