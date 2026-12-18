import { useEffect, useMemo, useState } from "react";
import { conditionColors, seriesHex } from "@/lib/color";
import { draftColors } from "./draftColors";
import { Button, Notice, NoticeActions } from "@/components";
import { BulkBar } from "./BulkBar";
import { FillChoices } from "./FillChoices";
import { listed } from "@/lib/format";
import { differentSamples, eachSampleACondition, noteHolds, noteIn, splitByFileName, withoutBlankOffer } from "./fill";
import { LeftOutList, UndoBar } from "./LeaveOut";
import { ConditionRow } from "./ConditionRow";
import { ControlRow } from "./ControlRow";
import type { AnalysisId } from "@/api/types";
import { usesExtras } from "./manifest";
import { useSelection } from "./selection";
import type { Experiment } from "./useExperiment";
import { useConditionDrag } from "./useConditionDrag";
import { useTileDrag } from "./useTileDrag";
import s from "./ExperimentWorkspace.module.css";

/** Bring a condition into view and focus its name: the footer's link to a problem. */
export function jumpToCondition(id: string) {
  const el = document.getElementById(`cond-${id}`);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  el?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
}


/** The conditions, each a row of stack tiles, with the bulk bar while stacks are selected. */
export function ConditionSheet({ ex, sheetKind }: { ex: Experiment; sheetKind: AnalysisId }) {
  const { draft, dispatch, mapped, blanksUsed, startFolder, analysis, out } = ex;
  const colors = useMemo(() => draftColors(draft, conditionColors, (i) => seriesHex()[i] ?? ""), [draft]);
  const extras = usesExtras(sheetKind);
  const selection = useSelection(draft);
  const drag = useTileDrag({ selected: selection.ids, usesBlanks: blanksUsed, dispatch });
  const move = useConditionDrag(dispatch);
  const [said, announce] = useState("");
  const { clear } = selection;
  // no condition has a blank: one sentence over the sheet, not the same one under every row
  const noBlank = blanksUsed && draft.conditions.length > 1 && draft.conditions.every((c) => c.stacks.length > 0 && !c.blanks.length);
  // a file that cannot be read keeps its reason for the run's record and Methods ("not a TIFF file"), never only
  // "could not be read or measured" (r14 walk-3 R14-3); any other is left out by choice (`leaveOutUnreadable`)
  const leaveOut = (ids: string[]) => {
    ex.leaveOutUnreadable(ids);
    clear();
  };

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && clear();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clear]);

  return (
    <>
      <SheetHead ex={ex} noBlank={noBlank} />
      <div className={s.rows}>
        {draft.conditions.map((c, i) => (
          <ConditionRow
            key={c.id}
            draft={draft}
            condition={c}
            index={i}
            dispatch={dispatch}
            problems={mapped.filter((p) => p.conditionIds.includes(c.id))}
            usesBlanks={blanksUsed}
            noBlankSaid={noBlank}
            usesExtras={extras}
            noun={ex.noun}
            // every condition's colour can be chosen, which Results and the run's figures then draw (`color_chosen`)
            colorable={!!analysis?.group_fields.includes("color")}
            hex={colors.get(c.id)}
            selection={selection}
            drag={drag}
            move={move}
            startFolder={startFolder}
            announce={announce}
            onLeaveOut={leaveOut}
            onRemove={() => out.removeCondition(c.id)}
            unreadable={ex.unreadable}
            unfit={ex.unfitPaths} images={ex.images}
          />
        ))}
      </div>
      <LeftOutList draft={draft} onPutBack={out.putBack} />
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
      {selection.ids.length > 0 && <BulkBar draft={draft} ids={selection.ids} usesExtras={extras} dispatch={dispatch} onClear={clear} onLeaveOut={leaveOut} />}
      {selection.ids.length === 0 && out.undo && <UndoBar text={out.undo} onUndo={out.restore} onDismiss={out.dismiss} />}
    </>
  );
}

/** Over the conditions: what the fill left to say, and under it which condition is the control (the notes ask for one). */
function SheetHead({ ex, noBlank }: { ex: Experiment; noBlank: boolean }) {
  return (
    <>
      <SheetNotices ex={ex} noBlank={noBlank} />
      {/* one condition is read against nothing: no control to choose */}
      {ex.draft.conditions.length > 1 && <ControlRow ex={ex} />}
    </>
  );
}

/** What the fill left to say: the folder's notes, and extra fields this analysis does not have. */
function SheetNotices({ ex, noBlank }: { ex: Experiment; noBlank: boolean }) {
  const { ignoredExtras, analysis, nesting } = ex;
  // what the fill said, as long as it still holds: never a split note after a rename, nor the control question once one is chosen
  const notes = ex.notes.filter((n) => noteHolds(n, ex.draft)).map((n) => withoutBlankOffer(noteIn(n, ex.draft, ex.noun), ex.blanksUsed));
  // one condition of stacks named apart: likely different samples pooled, one click makes each its own
  const mixed = differentSamples(ex.draft);
  // folders named like dates or batches, whose files read as conditions (the fill's note): one click reads them so
  const byName = notes.length ? splitByFileName(ex.draft) : null;
  if (!notes.length && !(ignoredExtras > 0 && analysis) && !noBlank && !mixed) return null;
  // stacks in sub-folders of the condition folders, or a sample sheet: the other ways to read them, one click away
  const current = nesting && nesting.folder === ex.draft.folder ? nesting : null;
  return (
    <div className={s.notes}>
      {mixed && (
        <Notice>
          <span id="mixed-samples">{`These ${mixed.length} stacks look like ${mixed.length} different samples, pooled in one condition, so nothing is compared.`}</span>
          <NoticeActions>
            <Button size="sm" aria-describedby="mixed-samples" onClick={() => ex.dispatch({ type: "load", draft: eachSampleACondition(ex.draft) })}>
              Make each a condition, by its file name
            </Button>
          </NoticeActions>
        </Notice>
      )}
      {notes.length > 0 && (
        <Notice tone="info">
          {notes.join(" ")}
          {current && <FillChoices nesting={current} onFill={(mode) => void ex.fill(current.folder, mode)} />}
          {byName && (
            <NoticeActions>
              <Button size="sm" variant="quiet" onClick={() => ex.out.replace(byName, `Conditions read from the file names: ${listed(byName.conditions.map((c) => c.name))}`)}>
                Split by file name
              </Button>
            </NoticeActions>
          )}
        </Notice>
      )}
      {noBlank && (
        <Notice>
          No condition has a blank, so no background is subtracted. Choose one under a condition&rsquo;s name; its menu can give it to every condition.
        </Notice>
      )}
      {ignoredExtras > 0 && analysis && (
        <Notice>
          {analysis.title} has no extra fields, so {ignoredExtras === 1 ? "the stack marked extra is" : `the ${ignoredExtras} stacks marked extra are`} left out of this run. Their marks stay
          for the other analyses.
        </Notice>
      )}
    </div>
  );
}
