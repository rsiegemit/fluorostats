import { Button, Notice } from "@/components";
import { datasetName } from "@/lib/runName";
import { dataFolder } from "./naming";
import type { Experiment } from "./useExperiment";
import s from "./ExperimentWorkspace.module.css";

export { fromElsewhere, openDataset } from "./openDataset";

/**
 * When the experiment being set up comes from another dataset than the one open now (the
 * title names the open one), say so, and offer to start one from the open dataset: the
 * current experiment is set aside under its dataset and comes back when that one is opened
 * and this is asked again. "Keep this one" leaves it as it is. Until the answer nothing
 * changes: Explore's tune of the open dataset waits (`useExperimentSetup`).
 */
export function DatasetSwitch({ ex }: { ex: Experiment }) {
  const open = ex.openDataset;
  if (!open || !ex.switchPending) return null;
  const mine = dataFolder(ex.draft);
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
          <Button size="sm" variant="quiet" onClick={ex.keepThisOne}>
            Keep this one
          </Button>
        </span>
      </Notice>
    </div>
  );
}
