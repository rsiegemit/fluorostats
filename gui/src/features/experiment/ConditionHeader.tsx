import { useState } from "react";
import clsx from "clsx";
import { Trash2 } from "lucide-react";
import { ICON } from "@/components/icon";
import { Button, IconButton, Notice, NoticeActions } from "@/components";
import { BlankLine } from "./BlankLine";
import { ColorDot } from "./ColorDot";
import { type Action, conditionSummary, eachImage } from "./model";
import type { MappedProblem } from "./problems";
import { recheck } from "./thumbs";
import s from "./ConditionRow.module.css";
import type { Condition } from "./draft";

interface HeaderProps {
  condition: Condition;
  isControl: boolean;
  dispatch: (a: Action) => void;
  problems: MappedProblem[];
  /** Why the server cannot read a stack, or the analysis cannot measure one, by path: such stacks are not counted. */
  unreadable: ReadonlyMap<string, string>;
  /** Those of them read that the analysis cannot measure (`unfitPaths`). */
  unfit?: ReadonlySet<string>;
  /** How many images each multi-image file holds, by path: counted once per image. */
  images?: ReadonlyMap<string, number>;
  usesBlanks: boolean;
  /** No condition has a blank, which the sheet says once: the row does not say it again. */
  noBlankSaid?: boolean;
  usesExtras: boolean;
  /** What a sample is called (`sampleNoun`). */
  noun?: string;
  /** Its colour as the board and the figures draw it (`draftColors`). */
  hex?: string;
  /** The analysis draws each condition in its colour (the manifest group's `color`), so it can be chosen. */
  colorable: boolean;
  /** The name as the header shows it while not edited: cut so it stays apart from the other conditions'. */
  shownName: string;
  /** Every blank of the experiment: the ones this condition may choose from. */
  blankPool: readonly string[];
  blankOver: boolean;
  blankDrop: object;
  onChooseBlank: () => void;
  /** Leave stacks out of the run (with an Undo): the answer to stacks that cannot be read. */
  onLeaveOut: (stackIds: string[]) => void;
  /** Remove the condition (with an Undo). */
  onRemove: () => void;
}

/** A condition none of whose stacks is used, said as its note says why: files that read but that the analysis cannot
    measure (one value throughout, a z-stack for a 2D analysis) are never "No stack that can be read" (r15 ood N8). */
export function noneUsable(stacks: readonly { path: string }[], unfit: ReadonlySet<string> = new Set(), noun = "stack"): string {
  const measured = stacks.filter((st) => unfit.has(st.path)).length;
  const why = measured === stacks.length ? "measured" : measured ? "read or measured" : "read";
  return `No ${noun} that can be ${why}`;
}

/** The id of a condition's note on the files it cannot read (each such tile is described by it). */
export const unreadableNoteId = (conditionId: string) => `unreadable-${conditionId}`;

/** The condition's colour dot, its name and how many stacks it has, its blank, and what is wrong with it. */
export function ConditionHeader(p: HeaderProps) {
  const { condition: c, dispatch } = p;
  // by path, as the sheet counts them (`readableDraft`): ids can repeat in a restored draft, paths cannot
  const readable = c.stacks.filter((st) => !p.unreadable.has(st.path));
  const [editing, setEditing] = useState(false);
  return (
    <div className={s.header}>
      <div className={s.nameLine}>
        <ColorDot condition={c} dispatch={dispatch} colorable={p.colorable} hex={p.hex} />
        <input
          className={clsx(s.name, !c.name.trim() && s.invalid)}
          value={editing ? c.name : p.shownName}
          // the whole name, where it is cut (by `shownName`, or by the box's own ellipsis)
          title={c.name.trim() ? c.name : undefined}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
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
          onClick={p.onRemove}
        />
      </div>
      {/* the stacks that cannot be read are not counted: the problem below names them */}
      <p className={s.summary}>
        {readable.length || !c.stacks.length ? conditionSummary({ ...c, stacks: eachImage(readable, p.images ?? new Map()) }, p.isControl, { blanks: p.usesBlanks, extras: p.usesExtras, noun: p.noun }) : noneUsable(c.stacks, p.unfit, p.noun)}
      </p>
      {p.usesBlanks && <BlankLine condition={c} pool={p.blankPool} dispatch={dispatch} over={p.blankOver} drop={p.blankDrop} onChoose={p.onChooseBlank} />}
      <Problems {...p} />
    </div>
  );
}

/** Each problem as one sentence after a warning mark, with its one action. */
function Problems({ condition: c, problems, usesBlanks, noBlankSaid, usesExtras, onChooseBlank, onLeaveOut, onRemove, dispatch }: HeaderProps) {
  const suggested = usesExtras ? c.stacks.filter((st) => st.suggestion) : [];
  return (
    <>
      {usesBlanks && !c.blanks.length && !noBlankSaid && (
        <Notice>
          No blank, so no background is subtracted.
          <NoticeActions>
            <Button size="sm" onClick={onChooseBlank}>
              Choose a blank
            </Button>
          </NoticeActions>
        </Notice>
      )}
      {problems.map((p) => (
        <Notice key={p.text}>
          <span id={p.unreadable ? unreadableNoteId(c.id) : undefined} title={p.missing?.join("\n")}>
            {p.text}
          </span>
          {/* a blank the run cannot use: removing it lets the condition run without one */}
          {p.blank && !p.missing && c.blanks.length > 0 && (
            <NoticeActions>
              <Button size="sm" onClick={() => c.blanks.forEach((path) => dispatch({ type: "removeBlank", id: c.id, path }))}>
                {c.blanks.length === 1 ? "Remove the blank" : "Remove the blanks"}
              </Button>
            </NoticeActions>
          )}
          {/* fields saved one file per channel: leave out the files of the channels not to measure */}
          {p.channels && (
            <NoticeActions>
              {p.channels.map((ch) => (
                <Button key={ch.label} size="sm" onClick={() => onLeaveOut(ch.stackIds)}>
                  {ch.label}
                </Button>
              ))}
            </NoticeActions>
          )}
          {p.unreadable && (
            <UnreadableActions
              condition={c}
              problem={p}
              onLeaveOut={onLeaveOut}
              onRemove={onRemove}
              onRemoveBlank={() => c.blanks.forEach((path) => dispatch({ type: "removeBlank", id: c.id, path }))}
            />
          )}
        </Notice>
      ))}
      {suggested.length > 0 && <Notice>{extrasLine(suggested.length)}</Notice>}
    </>
  );
}

/** What to do about stacks that cannot be read: leave them out (with an Undo), or ask again once fixed in place. */
interface UnreadableActionsProps {
  condition: Condition;
  problem: MappedProblem;
  onLeaveOut: (ids: string[]) => void;
  onRemove: () => void;
  onRemoveBlank: () => void;
}

function UnreadableActions({ condition: c, problem, onLeaveOut, onRemove, onRemoveBlank }: UnreadableActionsProps) {
  const { stackIds } = problem;
  const paths = c.stacks.filter((st) => stackIds.includes(st.id)).map((st) => st.path);
  const described = unreadableNoteId(c.id);
  // the one answer that leaves something to run: without the blank, without the condition, or without the files
  const answer = problem.blankless ? (
    <Button size="sm" onClick={onRemoveBlank} aria-describedby={described}>
      {c.blanks.length === 1 ? "Remove the blank" : "Remove the blanks"}
    </Button>
  ) : problem.whole ? (
    <Button size="sm" onClick={onRemove} aria-describedby={described}>
      {`Leave out ${c.name.trim() || "this condition"}`}
    </Button>
  ) : (
    <Button size="sm" onClick={() => onLeaveOut(stackIds)} aria-describedby={described}>
      {stackIds.length === 1 ? "Leave it out" : "Leave them out"}
    </Button>
  );
  return (
    <NoticeActions>
      {answer}
      <Button size="sm" onClick={() => recheck(paths)} aria-describedby={unreadableNoteId(c.id)}>
        Check again
      </Button>
    </NoticeActions>
  );
}

/** One line for the stacks that may be extra fields; each tile carries its own question. */
export const extrasLine = (n: number) => (n === 1 ? "One possible extra field" : `${n} possible extra fields`);
