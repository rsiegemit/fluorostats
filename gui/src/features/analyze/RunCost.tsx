import type { PreviewEstimate } from "@/api/types";
import { Tooltip } from "@/components";
import { NEST_LEVELS } from "@/features/experiment/fill";
import { estimateText } from "@/features/experiment/runEstimate";
import { useHeaders } from "@/features/experiment/headers";
import { type CheckedAnalysis, unmeasurable } from "@/features/experiment/imagingChecks";
import { headerImaging } from "@/features/experiment/useStackChecks";
import { useTreeStacks } from "@/features/jobs/useTreeStacks";
import { costLine, memoryText } from "./budgetText";
import s from "./AnalyzePanel.module.css";
import { looksLikeBlank } from "@/lib/names";
import { sampleNoun } from "@/lib/sampleNoun";

/** What the whole experiment would cost with these settings, on one line beside the button ("616 MB", or
    "14 stacks · about 3 minutes"), and in full in its tooltip ("14 stacks in this dataset, about 3 minutes here; this
    stack needs about 615.5 MB of memory"; "image" for a single plane, `planes` 1). Single pictures count only for an
    analysis of images (`analysis.planes` "2d"), as a fill leaves them out of a z-stack analysis (r31 real-data G-2). The time shows once a run of this
    analysis has finished on this computer; the memory for analyses that can pool pixels (`estimate`, of the open stack). */
export function RunCost({ kind, estimate, planes = null, analysis = null }: { kind: string; estimate?: PreviewEstimate | null; planes?: number | null; analysis?: CheckedAnalysis | null }) {
  const noun = sampleNoun(analysis, planes === 1);
  // what a run would measure: the stacks a reader opens, never a blank, an empty file or one no reader opens
  const tree = useTreeStacks();
  const left = analysis?.planes === "2d" ? [] : tree.pictures;
  const opened = tree.readable.filter((p) => !looksLikeBlank(p) && !left.includes(p));
  // and whose header reads, as Experiment counts them (`useHeaders`): a broken file opens no stack (r13 ood M6)
  const headers = useHeaders(opened);
  const read = opened.filter((p) => headers.get(p)?.state !== "unreadable");
  // and that the analysis can measure, as a fill counts them (`unmeasurable`): a lone 2D image is no z-stack (r35 real-data)
  const unfit = unmeasurable(headerImaging(new Map(), headers), analysis);
  const readable = read.filter((p) => !unfit.has(p));
  // each image a file holds is a stack the run measures (an OME-TIFF's series), as Experiment and the Runs list count them
  const stacks = readable.reduce((n, p) => n + (headers.get(p)?.series ?? 1), 0);
  const unreadable = tree.paths.filter((p) => !looksLikeBlank(p) && !left.includes(p)).length - readable.length;
  const unfitCount = read.length - readable.length;
  const time = estimateText(kind, stacks);
  const count = stacks < 1 ? null : `${stacks} ${stacks === 1 ? noun : `${noun}s`}`;
  const why = unfitCount >= unreadable ? "measured" : unfitCount ? "read or measured" : "read";
  const cannot = unreadable > 0 ? ` (${unreadable} more ${unreadable === 1 ? "file" : "files"} cannot be ${why})` : "";
  // the depth the count reads, as a fill reads it: one total for one folder in Explore and in Experiment
  const dataset = count && `${count} in this dataset, counting its first ${NEST_LEVELS} levels of sub-folders${cannot}${time ? `, ${time} here` : ""}`;
  const memory = estimate ? `this ${noun} needs ${memoryText(estimate)}` : null;
  if (!dataset && !memory) return null;
  const full = [dataset, memory].filter(Boolean).join("; ");
  // the memory alone when known (the line is narrow beside the button), else the count and the time
  // the same bytes the sentence names: the analysis's own when it fits, the peak when it does not
  // the count first, then the open stack's memory when known, else the time: "4 stacks" over "231 MB" ("for this stack" is in the sentence)
  const rest = estimate ? costLine(estimate) : time;
  const sentence = `${full.charAt(0).toUpperCase()}${full.slice(1)}.`;
  // plain text, not a tab stop: the pointer reads the sentence in the tooltip, a screen reader reads it in the line
  return (
    <Tooltip content={sentence} className={s.costTip}>
      <p className={s.cost}>
        {/* the count, then the time or memory on a line of its own under it: both whole, never cut ("24 stacks · un…":
            r13 desktop X11, aes X15) */}
        <span aria-hidden="true" className={s.costLine}>
          {count && <span className={s.costCount}>{count}</span>}
          {rest && <span className={s.costRest}>{rest}</span>}
        </span>
        <span className="visually-hidden">{sentence}</span>
      </p>
    </Tooltip>
  );
}
