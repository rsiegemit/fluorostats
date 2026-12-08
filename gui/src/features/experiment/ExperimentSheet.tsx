import { useState } from "react";
import { FolderInput as FolderInputIcon, Plus, Save } from "lucide-react";
import { Button } from "@/components";
import { basename } from "@/lib/format";
import { SaveForm } from "./SaveForm";
import { SheetBody } from "./SheetBody";
import type { Experiment } from "./useExperiment";
import { useSaveExperiment } from "./useSaveExperiment";
import s from "./ExperimentWorkspace.module.css";

/** The experiment column: title and actions, the save row, and the conditions (or where to start). */
export function ExperimentSheet({ ex, firstRoot }: { ex: Experiment; firstRoot: string | null }) {
  const [refill, setRefill] = useState(false);
  const { save, setSave, doSave, toggle } = useSaveExperiment(ex.manifestKind, ex.manifest, ex.draft, firstRoot);

  return (
    <section className={s.sheet} aria-label="Experiment">
      <SheetHeader ex={ex} refill={refill} onToggleRefill={() => setRefill(!refill)} saveOpen={save.open} onToggleSave={toggle} />
      {save.open && <SaveForm save={save} onChange={setSave} onSave={() => void doSave()} />}
      <SheetBody ex={ex} refill={refill} onRefill={setRefill} />
    </section>
  );
}

const subtitleOf = ({ manifestKind, draft, effectiveInput }: Experiment) =>
  manifestKind
    ? draft.folder
      ? `From ${basename(draft.folder)}`
      : "Conditions, their blanks and their stacks"
    : effectiveInput
      ? `Folder ${basename(effectiveInput)}`
      : "One folder, one sub-folder per condition";

interface SheetHeaderProps {
  ex: Experiment;
  refill: boolean;
  onToggleRefill: () => void;
  saveOpen: boolean;
  onToggleSave: () => void;
}

function SheetHeader({ ex, refill, onToggleRefill, saveOpen, onToggleSave }: SheetHeaderProps) {
  return (
    <header className={s.head}>
      <div className={s.titleBlock}>
        <input className={s.title} value={ex.title} aria-label="Experiment title" placeholder="Experiment title" onChange={(e) => ex.setTitleEdit(e.target.value)} />
        <span className={s.sub}>{subtitleOf(ex)}</span>
      </div>
      {ex.showSheet && (
        <div className={s.headActions}>
          <Button size="sm" variant="ghost" icon={<Plus size={14} strokeWidth={1.75} />} onClick={() => ex.dispatch({ type: "addCondition" })}>
            Add condition
          </Button>
          <Button size="sm" variant="ghost" icon={<FolderInputIcon size={14} strokeWidth={1.75} />} onClick={onToggleRefill} aria-expanded={refill}>
            Fill from a folder
          </Button>
          <Button size="sm" icon={<Save size={14} strokeWidth={1.75} />} disabled={!ex.counts.conditions} onClick={onToggleSave} aria-expanded={saveOpen}>
            Save experiment…
          </Button>
        </div>
      )}
    </header>
  );
}
