import { useState } from "react";
import { FolderInput, Plus } from "lucide-react";
import { Button, Tooltip } from "@/components";
import { basename, dirname } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import { FillCount } from "./FillCount";
import s from "./StartPanel.module.css";

interface StartPanelProps {
  startFolder: string | null;
  /** The stack the settings were tuned on, when arriving from Analyze. */
  tunedOn: string | null;
  onFill: (folder: string) => void;
  onEmpty: () => void;
}

/** How a folder fills the conditions, behind the button that does it. */
const FILL_RULES =
  "Each sub-folder becomes a condition. Stacks named control, blank or no fluo become its blank; second fields such as “dextran 1_2” are suggested as extra fields.";

/** The ways into an empty experiment: one line and the buttons. */
export function StartPanel({ startFolder, tunedOn, onFill, onEmpty }: StartPanelProps) {
  const [picking, setPicking] = useState(false);
  // A tuned stack usually sits in its condition's folder, inside the experiment folder.
  const experimentFolder = tunedOn ? dirname(dirname(tunedOn)) : null;
  return (
    <div className={s.start}>
      <h2 className={s.h}>No conditions yet</h2>
      <p className={s.lead}>Pick a folder with one sub-folder per condition, e.g. GelMA, ALMA 0.5 %, ALMA 1 %.</p>
      <div className={s.actions}>
        <Tooltip content={FILL_RULES}>
          <Button icon={<FolderInput size={15} strokeWidth={1.75} />} onClick={() => setPicking(!picking)} aria-expanded={picking}>
            Fill from a folder
          </Button>
        </Tooltip>
        {experimentFolder && (
          <Button onClick={() => onFill(experimentFolder)}>
            Fill from {basename(experimentFolder)}
          </Button>
        )}
        <Button variant="quiet" icon={<Plus size={15} strokeWidth={1.75} />} onClick={onEmpty}>
          Start empty
        </Button>
      </div>
      {picking && (
        <div className={s.picker}>
          <FolderPicker
            title="Folder with one sub-folder per condition"
            tall
            start={experimentFolder ?? startFolder}
            mode={{
              kind: "folder",
              action: "Fill from",
              summary: (f) => <FillCount folder={f} />,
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
