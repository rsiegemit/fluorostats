import { Plus } from "lucide-react";
import { Button, Notice } from "@/components";
import { ConditionBlock } from "./ConditionBlock";
import { type ManifestKind, usesExtras } from "./manifest";
import type { Experiment } from "./useExperiment";
import s from "./ExperimentWorkspace.module.css";

/** Bring a condition into view and focus its name: the checklist's link to the problem. */
export function jumpToCondition(id: string) {
  const el = document.getElementById(`cond-${id}`);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  el?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
}

/** The conditions, each with its blank and stacks, under the notes about how they were filled. */
export function ConditionSheet({ ex, manifestKind }: { ex: Experiment; manifestKind: ManifestKind }) {
  const { draft, dispatch, mapped, blanksUsed, startFolder, analysis } = ex;
  // the colour is written to the manifest only where the driver takes a group colour
  const colorable = !!analysis?.group_fields.includes("color");
  return (
    <>
      <SheetNotices ex={ex} manifestKind={manifestKind} />
      {draft.conditions.map((c, i) => (
        <div key={c.id} id={`cond-${c.id}`}>
          <ConditionBlock
            condition={c}
            index={i}
            count={draft.conditions.length}
            dispatch={dispatch}
            problems={mapped.filter((p) => p.conditionIds.includes(c.id))}
            usesBlanks={blanksUsed}
            usesExtras={usesExtras(manifestKind)}
            colorable={colorable}
            startFolder={startFolder}
          />
        </div>
      ))}
      <div className={s.addCondition}>
        <Button variant="ghost" icon={<Plus size={14} strokeWidth={1.75} />} onClick={() => dispatch({ type: "addCondition" })}>
          Add condition
        </Button>
      </div>
    </>
  );
}

/** What the fill left to say: the folder's notes, extras the analysis ignores, extras it suggests. */
function SheetNotices({ ex, manifestKind }: { ex: Experiment; manifestKind: ManifestKind }) {
  const { notes, ignoredExtras, analysis, counts, dispatch } = ex;
  return (
    <>
      {notes.length > 0 && (
        <div className={s.inset}>
          <Notice tone="info">{notes.join(" ")}</Notice>
        </div>
      )}
      {ignoredExtras > 0 && analysis && (
        <div className={s.inset}>
          <Notice tone="warn" title={`${analysis.title} has no extra fields`}>
            {ignoredExtras === 1
              ? "The stack marked extra counts as a sample here. Remove it if it should not count."
              : `The ${ignoredExtras} stacks marked extra count as samples here. Remove them if they should not count.`}
          </Notice>
        </div>
      )}
      {usesExtras(manifestKind) && counts.suggestions > 0 && (
        <div className={s.inset}>
          <div className={s.suggestBanner}>
            <div>
              <strong>
                {counts.suggestions === 1 ? "1 stack looks" : `${counts.suggestions} stacks look`} like an extra field
              </strong>
              <p>Extra fields are analysed and shown, but left out of the group statistics, so each sample counts once.</p>
            </div>
            <Button size="sm" onClick={() => dispatch({ type: "acceptSuggestions" })}>
              Mark {counts.suggestions === 1 ? "it" : `all ${counts.suggestions}`} as extra
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
