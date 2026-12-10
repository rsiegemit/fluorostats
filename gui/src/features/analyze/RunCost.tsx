import type { PreviewEstimate } from "@/api/types";
import { estimateText } from "@/features/experiment/runEstimate";
import { useTreeStacks } from "@/features/jobs/useTreeStacks";
import { looksLikeBlank } from "@/features/library/libraryModel";
import { memoryText } from "./budgetText";
import s from "./AnalyzePanel.module.css";

/** What the whole experiment would cost with these settings: "15 stacks in this dataset, about 3 minutes here;
    this stack needs about 2.1 GB of memory". The time shows once a run of this analysis has finished on this
    computer; the memory for analyses that can pool pixels (`estimate`, of the open stack). */
export function RunCost({ kind, estimate }: { kind: string; estimate?: PreviewEstimate | null }) {
  const stacks = useTreeStacks().paths.filter((p) => !looksLikeBlank(p)).length;
  const time = estimateText(kind, stacks);
  const dataset = stacks < 1 ? null : `${stacks} ${stacks === 1 ? "stack" : "stacks"} in this dataset${time ? `, ${time} here` : ""}`;
  const memory = estimate ? `this stack needs ${memoryText(estimate)}` : null;
  if (!dataset && !memory) return null;
  const line = [dataset, memory].filter(Boolean).join("; ");
  return <p className={s.cost}>{line.charAt(0).toUpperCase() + line.slice(1)}</p>;
}
