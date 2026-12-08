import { useState } from "react";
import { FolderInput, Plus } from "lucide-react";
import { Button } from "@/components";
import { basename, dirname } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import s from "./StartPanel.module.css";

interface StartPanelProps {
  startFolder: string | null;
  /** The stack the settings were tuned on, when arriving from Analyze. */
  tunedOn: string | null;
  onFill: (folder: string) => void;
  onEmpty: () => void;
}

/** The two ways into an empty experiment. */
export function StartPanel({ startFolder, tunedOn, onFill, onEmpty }: StartPanelProps) {
  const [picking, setPicking] = useState(false);
  // A tuned stack usually sits in its condition's folder, inside the experiment folder.
  const experimentFolder = tunedOn ? dirname(dirname(tunedOn)) : null;
  return (
    <div className={s.start}>
      <h2 className={s.h}>Set up the experiment</h2>
      <p className={s.lead}>
        Group your stacks by condition, give each condition its blank (a no-dye stack), then run one analysis on all of them. The quickest start is a folder
        with one sub-folder per condition, such as GelMA, ALMA 0.5 %, ALMA 1 %.
      </p>
      <div className={s.actions}>
        <Button variant="primary" icon={<FolderInput size={15} strokeWidth={1.75} />} onClick={() => setPicking(!picking)} aria-expanded={picking}>
          Fill from a folder
        </Button>
        <Button icon={<Plus size={15} strokeWidth={1.75} />} onClick={onEmpty}>
          Start empty
        </Button>
        {experimentFolder && (
          <Button variant="ghost" onClick={() => onFill(experimentFolder)}>
            Fill from {basename(experimentFolder)}
          </Button>
        )}
      </div>
      <ul className={s.facts}>
        <li>Each sub-folder becomes a condition, in natural order, with its own colour.</li>
        <li>Stacks named control, blank or no fluo become the condition’s blank.</li>
        <li>Second fields such as “dextran 1_2” are suggested as extra fields; you decide.</li>
      </ul>
      {picking && (
        <div className={s.picker}>
          <FolderPicker
            title="Folder with one sub-folder per condition"
            tall
            start={experimentFolder ?? startFolder}
            mode={{
              kind: "folder",
              action: "Fill from",
              onPick: (p) => {
                setPicking(false);
                onFill(p);
              },
            }}
            onCancel={() => setPicking(false)}
          />
        </div>
      )}
    </div>
  );
}
