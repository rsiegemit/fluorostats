import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { Run } from "@/api/types";
import { Button, Dialog, Notice } from "@/components";
import { CommandDialog } from "@/features/commands/CommandDialog";

/** The runs whose objects can be scored against a ground truth: 2D and 3D runs, which can save them as label images. */
export const SCORABLE: readonly string[] = ["quant2d", "quant3d"];

const TITLE = "Score against ground truth…";

/**
 * A 2D or 3D run's "Score against ground truth…": every label image the run saved, scored
 * against a folder of true label images matched by name (`validate --batch`). A run that saved
 * none says how to make one that does. Opened at once when Results was asked to (`?score=1`).
 */
export function ScoreRun({ run, path }: { run: Run; path: string }) {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get("score") === "1");
  if (!run.tool || !SCORABLE.includes(run.tool)) return null;
  const close = () => {
    setOpen(false);
    if (params.has("score"))
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.delete("score");
          return next;
        },
        { replace: true },
      );
  };
  const saved = run.config?.save_labels === true;
  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)}>
        {TITLE}
      </Button>
      {open && saved && <CommandDialog command="validate" input={path} given={{ batch: true }} run={{ path, control: null }} onClose={close} />}
      {open && !saved && (
        <Dialog
          title="Score against ground truth"
          onClose={close}
          footer={
            <Button variant="primary" onClick={close}>
              OK
            </Button>
          }
        >
          <Notice title="This run did not save its objects">
            To score a segmentation against a ground truth, run the analysis again with “Save the objects as label images” on (under More settings), then choose “{TITLE}” on that run.
          </Notice>
        </Dialog>
      )}
    </>
  );
}
