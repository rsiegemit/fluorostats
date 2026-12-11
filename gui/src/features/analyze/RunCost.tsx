import type { PreviewEstimate } from "@/api/types";
import { Tooltip } from "@/components";
import { estimateText } from "@/features/experiment/runEstimate";
import { useTreeStacks } from "@/features/jobs/useTreeStacks";
import { looksLikeBlank } from "@/features/library/libraryModel";
import { fmtBytes } from "@/lib/format";
import { memoryText } from "./budgetText";
import s from "./AnalyzePanel.module.css";

/** What the whole experiment would cost with these settings, on one line beside the button ("615.5 MB per
    stack", or "14 stacks · about 3 minutes"), and in full in its tooltip ("14 stacks in this dataset, about 3 minutes here; this stack
    needs about 615.5 MB of memory"). The time shows once a run of this analysis has finished on this
    computer; the memory for analyses that can pool pixels (`estimate`, of the open stack). */
export function RunCost({ kind, estimate }: { kind: string; estimate?: PreviewEstimate | null }) {
  const stacks = useTreeStacks().paths.filter((p) => !looksLikeBlank(p)).length;
  const time = estimateText(kind, stacks);
  const count = stacks < 1 ? null : `${stacks} ${stacks === 1 ? "stack" : "stacks"}`;
  const dataset = count && `${count} in this dataset${time ? `, ${time} here` : ""}`;
  const memory = estimate ? `this stack needs ${memoryText(estimate)}` : null;
  if (!dataset && !memory) return null;
  const full = [dataset, memory].filter(Boolean).join("; ");
  // the memory alone when known (the line is narrow beside the button), else the count and the time
  // the same bytes the sentence names: the analysis's own when it fits, the peak when it does not
  const fits = !estimate || estimate.fits || estimate.limit_bytes === null;
  const short = estimate ? `${fmtBytes(fits ? estimate.analysis_bytes : estimate.peak_bytes)} per stack${fits ? "" : ", too much here"}` : [count, time].filter(Boolean).join(" · ");
  const sentence = `${full.charAt(0).toUpperCase()}${full.slice(1)}.`;
  // plain text, not a tab stop: the pointer reads the sentence in the tooltip, a screen reader reads it in the line
  return (
    <Tooltip content={sentence} className={s.costTip}>
      <p className={s.cost}>
        <span aria-hidden="true">{short}</span>
        <span className="visually-hidden">{sentence}</span>
      </p>
    </Tooltip>
  );
}
