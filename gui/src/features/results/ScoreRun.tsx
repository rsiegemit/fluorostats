import { useSearchParams } from "react-router-dom";
import { useRoots } from "@/api/hooks";
import type { Run } from "@/api/types";
import { dirname } from "@/lib/format";
import { Button, Dialog, Notice } from "@/components";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { parentRunOf } from "./board/runFacts";
import s from "./RunView.module.css";

/** The runs whose objects can be scored against a ground truth: 2D and 3D runs, which can save them as label images. */
export const SCORABLE: readonly string[] = ["quant2d", "quant3d"];

const TITLE = "Score against ground truth…";

/** Asked to score a run whose analysis saves no label images (domains, depth, Live/Dead): why it cannot be, never
    advice to turn on a setting it does not have. */
function NotScorable({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      title="Score against ground truth"
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          OK
        </Button>
      }
    >
      <Notice title="Scoring is not available for this analysis">
        Scoring compares a run&apos;s objects, saved as label images, with true label images. Only 3D network and coverage and 2D coverage can save their objects that way, so this
        analysis cannot be scored. To score a segmentation, run one of those on the same data with “Save the objects as label images” on (under More settings).
      </Notice>
    </Dialog>
  );
}

/** Whether `path` is `root` or lies inside it. */
const within = (path: string, root: string) => path === root || path.startsWith(`${root.replace(/[\\/]+$/, "")}/`) || path.startsWith(`${root.replace(/[\\/]+$/, "")}\\`);

/** Where the ground-truth chooser opens: the folder holding the data folder the run read, so a truth folder beside it
    and the data folder itself (truths named apart from their images) both show; the data folder itself when the folder
    above it cannot be browsed (a data folder at the top of an allowed folder); else the picker's own start. */
export function truthStart(read: string | null, roots: readonly string[]): string | undefined {
  if (!read) return undefined;
  const up = dirname(read);
  return roots.some((r) => within(up, r)) ? up : read;
}

/**
 * A 2D or 3D run's "Score against ground truth…", above its results when it saved its objects:
 * every label image it saved, scored against a folder of true label images matched by name
 * (`validate --batch`). Asked for (`?score=1`, the palette's) on a run that saved none, it says
 * how to make one that does.
 */
export function ScoreRun({ run, path }: { run: Run; path: string }) {
  const [params, setParams] = useSearchParams();
  const roots = useRoots().data?.roots ?? [];
  // kept in the URL, not in this component: the board's views remount it when the run's tables reload
  const open = params.get("score") === "1";
  const scorable = !!run.tool && SCORABLE.includes(run.tool);
  if (!scorable && !open) return null;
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
  if (!scorable) return <NotScorable onClose={close} />;
  const saved = run.config?.save_labels === true;
  // the truth is looked for beside, or in, the data folder the run read (`truthStart`)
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
      {open && saved && <CommandDialog command="validate" input={path} given={{ batch: true, pair_by: "stem" }} run={parentRunOf(run)} browseFrom={truthStart(read, roots)} onClose={close} />}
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
