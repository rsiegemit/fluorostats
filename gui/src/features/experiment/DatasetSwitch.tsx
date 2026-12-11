import { useState } from "react";
import { useApp } from "@/app/store";
import { useRoots } from "@/api/hooks";
import { rootOf } from "@/features/library/libraryModel";
import { useDatasetOf } from "@/features/jobs/useTreeStacks";
import { Button, Notice } from "@/components";
import { datasetName } from "@/lib/runName";
import { dataFolder } from "./naming";
import type { Experiment } from "./useExperiment";
import s from "./ExperimentWorkspace.module.css";

const within = (path: string, folder: string) => path === folder || path.startsWith(`${folder.replace(/[\\/]+$/, "")}/`) || path.startsWith(`${folder.replace(/[\\/]+$/, "")}\\`);

/** The dataset open now, the one the window's title names: the open stack's dataset (`useDatasetOf`), else the folder
    the library shows; null when that folder may not be read. */
export function openDataset(stackDataset: string | null, folderPath: string | null, roots: readonly string[]): string | null {
  const open = stackDataset ?? folderPath;
  return open && rootOf(open, [...roots]) ? open : null;
}

/** Whether the experiment's stacks come from another dataset than the one open now. */
export function fromElsewhere(stacks: readonly string[], open: string | null): boolean {
  return !!open && stacks.length > 0 && !stacks.some((p) => within(p, open));
}

/**
 * When the experiment being set up comes from another dataset than the one open now (the
 * title names the open one), say so, and offer to start one from the open dataset: the
 * current experiment is set aside under its dataset and comes back when that one is opened
 * and this is asked again. "Keep this one" leaves it as it is.
 */
export function DatasetSwitch({ ex }: { ex: Experiment }) {
  const stackDataset = useDatasetOf(useApp((st) => st.stackPath));
  const open = openDataset(stackDataset, useApp((st) => st.folderPath), useRoots().data?.roots ?? []);
  const [kept, setKept] = useState<string | null>(null);
  const stacks = ex.draft.conditions.flatMap((c) => c.stacks.map((st) => st.path));
  const mine = dataFolder(ex.draft);
  if (!open || kept === open || !fromElsewhere(stacks, open)) return null;
  const name = datasetName(open);
  const start = () => {
    if (!ex.swap(mine, open)) void ex.fill(open);
  };
  return (
    <div className={s.switch}>
      <Notice title={`This experiment is from ${mine ? datasetName(mine) : "another dataset"}.`}>
        {name} is open now.{" "}
        <span className={s.switchActions}>
          <Button size="sm" onClick={start}>
            Start from {name}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => setKept(open)}>
            Keep this one
          </Button>
        </span>
      </Notice>
    </div>
  );
}
