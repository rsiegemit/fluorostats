import { useSearchParams } from "react-router-dom";
import type { Run } from "@/api/types";
import { Button, Dialog, Notice } from "@/components";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { dirname } from "@/lib/format";
import { parentRunOf } from "./board/runFacts";
import s from "./RunView.module.css";

/** The runs whose objects can be scored against a ground truth: 2D and 3D runs, which can save them as label images. */
export const SCORABLE: readonly string[] = ["quant2d", "quant3d"];

const TITLE = "Score against ground truth…";

/**
 * A 2D or 3D run's "Score against ground truth…", above its results when it saved its objects:
 * every label image it saved, scored against a folder of true label images matched by name
 * (`validate --batch`). Asked for (`?score=1`, the palette's) on a run that saved none, it says
 * how to make one that does.
 */
export function ScoreRun({ run, path }: { run: Run; path: string }) {
  const [params, setParams] = useSearchParams();
  // kept in the URL, not in this component: the board's views remount it when the run's tables reload
  const open = params.get("score") === "1";
  if (!run.tool || !SCORABLE.includes(run.tool)) return null;
  const setOpen = (on: boolean) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (on) next.set("score", "1");
        else next.delete("score");
        return next;
      },
      { replace: true },
    );
  const close = () => setOpen(false);
  const saved = run.config?.save_labels === true;
  // the truth is looked for beside the data the run read
  const read = typeof run.config?.input_dir === "string" ? run.config.input_dir : null;
  return (
    <>
      {saved && (
        <p className={s.scoreBar}>
          This run saved its objects as label images.
          <Button size="sm" onClick={() => setOpen(true)}>
            {TITLE}
          </Button>
        </p>
      )}
      {open && saved && <CommandDialog command="validate" input={path} given={{ batch: true }} run={parentRunOf(run)} browseFrom={read ? dirname(read) : undefined} onClose={close} />}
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
