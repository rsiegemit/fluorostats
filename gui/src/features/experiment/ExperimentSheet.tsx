import { type ReactNode, useState } from "react";
import { listed, count, numberWord } from "@/lib/format";
import { Plus } from "lucide-react";
import { ICON } from "@/components/icon";
import { Button, Tooltip } from "@/components";
import { useMenuFlag } from "@/lib/host/menuState";
import { datasetName } from "@/lib/runName";
import { useModKey } from "@/lib/useModKey";
import { draftByImage, stacksSentence, type Uses } from "./model";
import { usesExtras } from "./manifest";
import { leftOutNoun } from "@/lib/leftOutNoun";
import { DatasetSwitch } from "./DatasetSwitch";
import type { MappedProblem } from "./problems";
import { SaveForm } from "./SaveForm";
import { unreadableIds } from "./runReadiness";
import { readableDraft } from "./unreadable";
import { SheetBody } from "./SheetBody";
import type { Experiment } from "./useExperiment";
import { useSaveExperiment } from "./useSaveExperiment";
import s from "./ExperimentWorkspace.module.css";
import type { Draft } from "./draft";

/** The experiment column: what it is and its actions, the save row, and the conditions (or where to start). */
export function ExperimentSheet({ ex, runsFolder, libraryToggle }: { ex: Experiment; runsFolder: string | null; libraryToggle?: ReactNode }) {
  const [refill, setRefill] = useState(false);
  const { save, setSave, doSave, toggle } = useSaveExperiment(ex.manifestKind, ex.manifest, ex.draft, runsFolder);
  // ⌘S and File › Save Experiment… open the save row, as the header's button does
  const canSave = ex.showSheet && ex.counts.conditions > 0;
  useMenuFlag("canSave", canSave);
  useModKey("s", () => {
    if (canSave && !save.open) toggle();
  });

  return (
    <section className={s.sheet} aria-label="Experiment">
      <div className={s.scroller}>
        <SheetHeader ex={ex} libraryToggle={libraryToggle} refill={refill} onToggleRefill={() => setRefill(!refill)} saveOpen={save.open} onToggleSave={toggle} />
        <DatasetSwitch ex={ex} />
        {save.open && <SaveForm save={save} onChange={setSave} onSave={(agreed) => void doSave(agreed)} />}
        <SheetBody ex={ex} refill={refill} onRefill={setRefill} />
      </div>
    </section>
  );
}


/** Where the conditions came from, in one sentence: "16 stacks from Lab Gel A, in four conditions." Label images and files
    named like blanks that Run asks about (`blankNamed`) are counted apart: "8 stacks and 8 label images", "9 stacks and 3
    files named like blanks". */
export function sheetSentence(draft: Draft, uses: Uses = { blanks: false, extras: false }, missing = 0, unreadable = 0, unfit = 0, blankNamed: readonly string[] = []): string {
  const asked = new Set(blankNamed);
  const all = draft.conditions.flatMap((c) => c.stacks);
  const labels = all.filter((st) => st.labels).length;
  const named = new Set(all.filter((st) => !st.labels && asked.has(st.path)).map((st) => st.path)).size;
  const apart = [
    ...(labels ? [labels === 1 ? "a label image" : `${labels} label images`] : []),
    ...(named ? [named === 1 ? "a file named like a blank" : `${named} files named like blanks`] : []),
  ];
  // one list, "12 stacks, 3 extra fields and 4 files named like blanks", never "… and … and …" (r13 walk-1 L-31)
  const own = stacksSentence(all.filter((st) => !st.labels && !asked.has(st.path)), uses);
  const parts = apart.length ? [...own.split(" and "), ...apart] : [own];
  const counted = parts.length > 1 ? listed(parts) : own;
  // the files gone are said at once, so the count is not read as what the run will read
  const stacks = missing ? `${counted} (${missing} missing)` : counted;
  // files that cannot be read are never counted as stacks (`draft` is without them): said beside the count; `unfit` of
  // them were read and cannot be measured by this analysis, said so
  const why = unfit >= unreadable ? "cannot be measured" : unfit ? "cannot be read or measured" : "cannot be read";
  const bad = unreadable ? `, and ${unreadable === 1 ? "a file" : `${unreadable} files`} that ${why}` : "";
  const source = draft.folder ? ` from ${datasetName(draft.folder)}` : "";
  const from = bad && source ? `${bad},${source}` : `${bad}${source}`;
  // a control is a reference for other conditions: one condition alone has none
  const control = draft.conditions.length > 1 ? draft.conditions.find((c) => c.id === draft.control) : undefined;
  // a condition with no stacks left does not run, as the board and the Record count: said apart, never in the count
  const ran = draft.conditions.filter((c) => c.stacks.length > 0).length;
  const empty = ran ? draft.conditions.length - ran : 0;
  const lead = `${stacks.charAt(0).toUpperCase()}${stacks.slice(1)}${from}, in ${count(draft.conditions.length - empty, "condition", undefined, true)}${empty ? `, ${numberWord(empty)} empty` : ""}.`;
  const gone = draft.leftOutStacks?.length ?? 0;
  // files that could not be read or measured are files, never stacks, once left out too (r14 walk-1 N-3)
  const noun = leftOutNoun((draft.leftOutStacks ?? []).map((x) => x.stack.path), draft.leftOutWhy, uses.noun ?? "stack");
  const out = gone ? ` ${gone === 1 ? `One ${noun} is` : `${gone} ${noun}s are`} left out, listed below.` : "";
  return `${control ? `${lead} ${control.name || "The first"} is the control.` : lead}${out}`;
}

/** How many of the draft's stacks the engine says are missing (a missing blank is not a stack). */
export const missingStacks = (problems: readonly MappedProblem[]): number => new Set(problems.filter((p) => p.missing && !p.blank).flatMap((p) => p.stackIds)).size;

/** How many of the stacks left aside the server read and the analysis cannot measure (each draft stack at such a path). */
const unfitCount = (ex: Experiment) => ex.draft.conditions.reduce((n, c) => n + c.stacks.filter((st) => ex.unfitPaths.has(st.path)).length, 0);

const subtitleOf = (ex: Experiment) =>
  ex.sheetKind && ex.showSheet
    ? sheetSentence(draftByImage(readableDraft(ex.draft, ex.unreadable), ex.images), { blanks: ex.blanksUsed, extras: usesExtras(ex.sheetKind), noun: ex.noun }, missingStacks(ex.mapped), unreadableIds(ex.mapped).length, unfitCount(ex), ex.blankAsk?.files ?? [])
    : null;

/** Why "Save experiment…" is dimmed, or null when it is not. */
export function saveWhyNot(ex: Pick<Experiment, "counts" | "manifestKind" | "analysis">): string | null {
  if (!ex.counts.conditions) return "Add a condition first: there is nothing to save yet.";
  if (ex.manifestKind) return null;
  return `${ex.analysis?.title ?? "This analysis"} is not saved as an experiment file. To run it again, open its run in Results and choose Repeat at other values….`;
}

interface SheetHeaderProps {
  ex: Experiment;
  libraryToggle?: ReactNode;
  refill: boolean;
  onToggleRefill: () => void;
  saveOpen: boolean;
  onToggleSave: () => void;
}

function SheetHeader({ ex, libraryToggle, refill, onToggleRefill, saveOpen, onToggleSave }: SheetHeaderProps) {
  return (
    <header className={s.head}>
      <div className={s.titleBlock}>
        <h1 className={s.title}>Conditions</h1>
        {subtitleOf(ex) && <p className={s.sub}>{subtitleOf(ex)}</p>}
      </div>
      {ex.showSheet && (
        <div className={s.headActions}>
          {libraryToggle}
          <Button variant="quiet" onClick={onToggleRefill} aria-expanded={refill}>
            Fill from a folder…
          </Button>
          {/* a dimmed Save says why: only an analysis that reads a manifest saves the experiment as one */}
          <Tooltip content={saveWhyNot(ex)} className={s.why}>
            <Button variant="quiet" disabled={!ex.counts.conditions || !ex.manifestKind} onClick={onToggleSave} aria-expanded={saveOpen}>
              Save experiment…
            </Button>
          </Tooltip>
          {/* one quiet style for the whole bar: the emphasis is the inspector's Run the experiment */}
          <Button variant="quiet" icon={<Plus {...ICON} />} onClick={() => ex.dispatch({ type: "addCondition" })}>
            New condition
          </Button>
        </div>
      )}
    </header>
  );
}
