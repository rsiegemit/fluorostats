import { useEffect, useState } from "react";
import { Notice } from "@/components";
import { BulkBar } from "./BulkBar";
import { UndoBar, useLeaveOut } from "./LeaveOut";
import { ConditionRow } from "./ConditionRow";
import { type ManifestKind, usesExtras } from "./manifest";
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

/** The tracer channel the analysis reads, for thumbnails (0 when the setting is not a channel index). */
const channelOf = (settings: Record<string, unknown>) => (typeof settings.channel === "number" ? settings.channel : 0);

/** The conditions, each a row of stack tiles, with the bulk bar while stacks are selected. */
export function ConditionSheet({ ex, manifestKind }: { ex: Experiment; manifestKind: ManifestKind }) {
  const { draft, dispatch, mapped, blanksUsed, startFolder, analysis } = ex;
  const extras = usesExtras(manifestKind);
  const selection = useSelection(draft);
  const drag = useTileDrag({ selected: selection.ids, usesBlanks: blanksUsed, dispatch });
  const move = useConditionDrag(dispatch);
  const [said, announce] = useState("");
  const { clear } = selection;
  const out = useLeaveOut(draft, dispatch);
  const leaveOut = (ids: string[]) => {
    out.leaveOut(ids);
    clear();
  };

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && clear();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clear]);

  return (
    <>
      <SheetNotices ex={ex} />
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
            usesExtras={extras}
            colorable={!!analysis?.group_fields.includes("color")}
            channel={channelOf(ex.settings)}
            selection={selection}
            drag={drag}
            move={move}
            startFolder={startFolder}
            announce={announce}
            onLeaveOut={leaveOut}
          />
        ))}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
      {selection.ids.length > 0 && <BulkBar draft={draft} ids={selection.ids} usesExtras={extras} dispatch={dispatch} onClear={clear} onLeaveOut={leaveOut} />}
      {selection.ids.length === 0 && out.undo && <UndoBar text={out.undo} onUndo={out.restore} onDismiss={out.dismiss} />}
    </>
  );
}

/** What the fill left to say: the folder's notes, and extra fields this analysis does not have. */
function SheetNotices({ ex }: { ex: Experiment }) {
  const { notes, ignoredExtras, analysis } = ex;
  if (!notes.length && !(ignoredExtras > 0 && analysis)) return null;
  return (
    <div className={s.notes}>
      {notes.length > 0 && <Notice tone="info">{notes.join(" ")}</Notice>}
      {ignoredExtras > 0 && analysis && (
        <Notice>
          {analysis.title} has no extra fields, so {ignoredExtras === 1 ? "the stack marked extra counts" : `the ${ignoredExtras} stacks marked extra count`} as{" "}
          {ignoredExtras === 1 ? "a stack" : "stacks"} here.
        </Notice>
      )}
    </div>
  );
}
