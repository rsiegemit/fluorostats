import { useEffect, useState } from "react";
import { Button, Tooltip } from "@/components";
import { basename, trimSep, within } from "@/lib/format";
import { DATASET_LAYOUT } from "@/lib/copy";
import { useAnalyses } from "@/api/hooks";
import type { AnalysisId } from "@/api/types";
import { sampleNoun } from "@/lib/sampleNoun";
import { useApp } from "@/app/store";
import { useDatasetOf } from "@/features/jobs/useTreeStacks";
import { FolderPicker } from "@/features/library/FolderPicker";
import { NEST_LEVELS } from "./fill";
import { libraryFolder, usableDataset, useLibraryRoots, useOpenDataset } from "./openDataset";
import { FillCount } from "./FillCount";
import { useConditionsAbove } from "./useConditionsAbove";
import { useHeaders } from "./headers";
import { draftSummary, draftToOffer, restorable, useSavedDrafts } from "./savedDrafts";
import s from "./StartPanel.module.css";
import type { Draft } from "./draft";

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
  if (!opened || !folder || roots.some((r) => trimSep(r) === trimSep(opened))) return null;
  const inside = within(folder, opened) && trimSep(folder) !== trimSep(opened);
  return inside && folder.slice(trimSep(opened).length + 1).split(/[\\/]/).length <= NEST_LEVELS ? opened : null;
}

/** The folder holding the whole experiment `folder` is part of, offered first: the folder the library shows holding
    `folder` a few levels down, else (for a folder found from a tuned stack, not the one the window opened) the folder
    above when its sub-folders look like conditions; never a library of datasets (`libraryFolder`). */
function useWholeExperiment(folder: string | null, opened: boolean, usesBlanks: boolean): string | null {
  const roots = useLibraryRoots();
  const shown = usableDataset(useApp((st) => st.folderPath), roots);
  const holding = openedDataset(shown, folder, roots);
  const conditionsAbove = useConditionsAbove(holding || opened ? null : folder, usesBlanks);
  return holding ?? conditionsAbove;
}

/** The experiment's own folder: the dataset the window has open (its title's), else the tuned stack's; never a library
    of datasets. `opened`: it is the window's. */
function useExperimentFolder(tunedOn: string | null): { folder: string | null; opened: boolean } {
  const roots = useLibraryRoots();
  const open = usableDataset(useOpenDataset(), roots);
  const tuned = usableDataset(useDatasetOf(tunedOn), roots);
  return { folder: open ?? tuned, opened: !!open };
}

/** The saved draft to offer for `folder`: the dataset at hand's only, never another dataset's nor one of a library of them. */
/** A saved draft's samples by its analysis's word: images for an analysis of single 2D images (r15 quant walk N-L4). */
function useDraftNoun(kept: { analysisId?: AnalysisId | null } | undefined) {
  return sampleNoun(useAnalyses().data?.find((a) => a.id === kept?.analysisId));
}

/** The draft to offer (`useSavedOffer`), what its samples are called (`useDraftNoun`), and its files the engine cannot read:
    no stacks, as the Experiment's header counts (r35 real-data D-1). */
function useDraftOffer(folder: string | null, wanted: boolean) {
  const offer = useSavedOffer(folder, wanted);
  const headers = useHeaders(offer ? offer.kept.draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)) : []);
  const unreadable = new Set([...headers].flatMap(([path, h]) => (h.state === "unreadable" ? [path] : [])));
  return [offer, useDraftNoun(offer?.kept as { analysisId?: AnalysisId | null } | undefined), unreadable] as const;
}

function useSavedOffer(folder: string | null, wanted: boolean) {
  const roots = useLibraryRoots();
  const saved = useSavedDrafts().data;
  return saved && wanted ? draftToOffer(saved, usableDataset(folder, roots), (f) => libraryFolder(f, roots)) : null;
}

/**
 * Fill from `folder` (the dataset at hand) once, when Explore's Set up the experiment brought the user here: the button
 * says it sets the experiment up, so it does (r13 walk-1 M-g). Not when an experiment saved earlier is offered (the
 * user chooses between them), nor with no dataset at hand (the buttons stay); the folder may be found a moment after
 * arrival, and leaving the panel before then drops the wish.
 */
function useFillOnArrival(folder: string | null, offered: boolean, onFill: (folder: string) => void) {
  const asked = useApp((st) => st.fillOnArrival);
  const setAsked = useApp((st) => st.setFillOnArrival);
  useEffect(() => () => setAsked(false), [setAsked]);
  useEffect(() => {
    if (!asked || offered || !folder) return;
    setAsked(false);
    onFill(folder);
    // once, when the folder is known: the fill itself replaces this panel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, offered, folder]);
}

/** The ways into an empty experiment: one line and the buttons. */
export function StartPanel({ startFolder, tunedOn, onFill, onEmpty, onContinue, usesBlanks }: StartPanelProps) {
  const [picking, setPicking] = useState(false);
  const { folder: experimentFolder, opened } = useExperimentFolder(tunedOn);
  // a stack inside one condition's folder: the folder above holds the whole experiment when its folders look like conditions
  const whole = useWholeExperiment(experimentFolder, opened, usesBlanks);
  const above = whole === experimentFolder ? null : whole;
  // with no dataset open, the latest draft: never the first root the pickers start in, which is no dataset at hand (r12)
  const [offer, noun, unreadable] = useDraftOffer(experimentFolder, !!onContinue);
  // only the dataset the window has open: a folder guessed from a tuned stack is the user's to confirm
  useFillOnArrival(opened ? (above ?? experimentFolder) : null, !!offer, onFill);
  return (
    <div className={s.start}>
      {offer && onContinue && (
        <p className={s.lead}>
          You were setting up an experiment on {basename(offer.folder)} ({draftSummary(offer.kept.draft, noun, unreadable)}).{" "}
          <Button size="sm" variant="primary" onClick={() => onContinue(restorable(offer))}>
            Continue it
          </Button>
        </p>
      )}
      <p className={s.lead}>{`Choose a folder that holds ${DATASET_LAYOUT}.`}</p>
      <div className={s.actions}>
        <Tooltip content={fillRules(usesBlanks)}>
          <Button onClick={() => setPicking(!picking)} aria-expanded={picking}>
            Fill from a folder
          </Button>
        </Tooltip>
        {above && (
          <Button onClick={() => onFill(above)}>
            Fill from {basename(above)}
          </Button>
        )}
        {experimentFolder && !above && (
          <Button onClick={() => onFill(experimentFolder)}>
            {`Fill from ${basename(experimentFolder)}`}
          </Button>
        )}
        <Button onClick={onEmpty}>
          Start empty
        </Button>
      </div>
      {picking && (
        <div className={s.picker}>
          <FolderPicker
            title="Folder holding the conditions"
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
