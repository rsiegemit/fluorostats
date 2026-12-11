import { useState } from "react";
import { FolderInput, Plus } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { Button, Tooltip } from "@/components";
import { basename } from "@/lib/format";
import { useRoots } from "@/api/hooks";
import { useApp } from "@/app/store";
import { useDatasetOf } from "@/features/jobs/useTreeStacks";
import { FolderPicker } from "@/features/library/FolderPicker";
import { NEST_LEVELS } from "./fill";
import { FillCount } from "./FillCount";
import { useConditionsAbove } from "./useConditionsAbove";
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
  /** The analysis takes a blank (no-dye) stack per condition. */
  usesBlanks: boolean;
}

/** How a folder fills the conditions, behind the button that does it: the blank sentence only for an analysis that takes blanks. */
const fillRules = (usesBlanks: boolean) =>
  `Each sub-folder becomes a condition; a folder without sub-folders is split by name (“A_1”, “A_2”, “B_1”).${usesBlanks ? " Stacks named blank, no fluo, no dye or unstained become its blank." : ""} Second fields such as “sample 1_2” are suggested as extra fields.`;

/** `opened` when it holds `folder` at most `NEST_LEVELS` folders down (as deep as a fill reads) and is no library root. */
export function openedDataset(opened: string | null, folder: string | null, roots: readonly string[]): string | null {
  const trim = (p: string) => p.replace(/[\\/]+$/, "");
  if (!opened || !folder || roots.some((r) => trim(r) === trim(opened))) return null;
  const rest = folder.startsWith(`${trim(opened)}/`) ? folder.slice(trim(opened).length + 1) : null;
  return rest !== null && rest.split("/").length <= NEST_LEVELS ? opened : null;
}

/** The folder holding the whole experiment `folder` is part of, offered first: the dataset the window has open (the
    title bar's) holding `folder` a few levels down, else the folder above when its sub-folders look like conditions. */
function useWholeExperiment(folder: string | null, usesBlanks: boolean): string | null {
  const conditionsAbove = useConditionsAbove(folder, usesBlanks);
  const opened = useApp((st) => st.folderPath);
  const roots = useRoots().data?.roots ?? [];
  return openedDataset(opened, folder, roots) ?? conditionsAbove;
}

/** The ways into an empty experiment: one line and the buttons. */
export function StartPanel({ startFolder, tunedOn, onFill, onEmpty, onContinue, usesBlanks }: StartPanelProps) {
  const [picking, setPicking] = useState(false);
  // A tuned stack sits in its condition's folder inside the experiment folder, or in a flat
  // experiment folder: never fill from a library root's unrelated stacks.
  const experimentFolder = useDatasetOf(tunedOn);
  // a stack inside one condition's folder: the folder above holds the whole experiment when its folders look like conditions
  const above = useWholeExperiment(experimentFolder, usesBlanks);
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
        <Tooltip content={fillRules(usesBlanks)}>
          <Button icon={<FolderInput {...ICON_LG} />} onClick={() => setPicking(!picking)} aria-expanded={picking}>
            Fill from a folder
          </Button>
        </Tooltip>
        {above && (
          <Button onClick={() => onFill(above)}>
            Fill from {basename(above)}
          </Button>
        )}
        {experimentFolder && (
          <Button onClick={() => onFill(experimentFolder)}>
            {`Fill from ${basename(experimentFolder)}${above ? " only" : ""}`}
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
              summary: (f) => <FillCount folder={f} usesBlanks={usesBlanks} />,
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
