import { useState } from "react";
import { FolderInput, Plus } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { Button, Tooltip } from "@/components";
import { basename } from "@/lib/format";
import { useDatasetOf } from "@/features/jobs/useTreeStacks";
import { FolderPicker } from "@/features/library/FolderPicker";
import { FillCount } from "./FillCount";
import type { Draft } from "./model";
import { draftSummary, draftToOffer, restorable, useSavedDrafts } from "./savedDrafts";
import s from "./StartPanel.module.css";

interface StartPanelProps {
  startFolder: string | null;
  /** The stack the settings were tuned on, when arriving from Analyze. */
  tunedOn: string | null;
  onFill: (folder: string) => void;
  onEmpty: () => void;
  /** Continue an experiment saved earlier (savedDrafts.ts), as it was kept. */
  onContinue?: (kept: { draft: Draft }) => void;
}

/** How a folder fills the conditions, behind the button that does it. */
const FILL_RULES =
  "Each sub-folder becomes a condition; a folder without sub-folders is split by name (“Sample A (1)”, “Sample B (1)”). Stacks named control, blank or no fluo become its blank; second fields such as “sample 1_2” are suggested as extra fields.";

/** The ways into an empty experiment: one line and the buttons. */
export function StartPanel({ startFolder, tunedOn, onFill, onEmpty, onContinue }: StartPanelProps) {
  const [picking, setPicking] = useState(false);
  // A tuned stack sits in its condition's folder inside the experiment folder, or in a flat
  // experiment folder: never fill from a library root's unrelated stacks.
  const experimentFolder = useDatasetOf(tunedOn);
  const saved = useSavedDrafts().data;
  const offer = saved && onContinue ? draftToOffer(saved, experimentFolder ?? startFolder) : null;
  return (
    <div className={s.start}>
      {offer && onContinue && (
        <p className={s.lead}>
          You were setting up an experiment on {basename(offer.folder)} ({draftSummary(offer.kept.draft)}).{" "}
          <Button size="sm" variant="primary" onClick={() => onContinue(restorable(offer))}>
            Continue it
          </Button>
        </p>
      )}
      <p className={s.lead}>Choose a folder that holds one sub-folder per condition, or stacks named by condition.</p>
      <div className={s.actions}>
        <Tooltip content={FILL_RULES}>
          <Button icon={<FolderInput {...ICON_LG} />} onClick={() => setPicking(!picking)} aria-expanded={picking}>
            Fill from a folder
          </Button>
        </Tooltip>
        {experimentFolder && (
          <Button onClick={() => onFill(experimentFolder)}>
            Fill from {basename(experimentFolder)}
          </Button>
        )}
        <Button variant="quiet" icon={<Plus {...ICON_LG} />} onClick={onEmpty}>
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
