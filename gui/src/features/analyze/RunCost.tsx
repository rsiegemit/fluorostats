import { estimateText } from "@/features/experiment/runEstimate";
import { useTreeStacks } from "@/features/jobs/useTreeStacks";
import { looksLikeBlank } from "@/features/library/libraryModel";
import s from "./AnalyzePanel.module.css";

/** What the whole experiment would cost with these settings: "15 stacks in this dataset, about 3 minutes here".
    The time shows once a run of this analysis has finished on this computer. */
export function RunCost({ kind }: { kind: string }) {
  const stacks = useTreeStacks().paths.filter((p) => !looksLikeBlank(p)).length;
  if (stacks < 1) return null;
  const time = estimateText(kind, stacks);
  return (
    <p className={s.cost}>
      {stacks} {stacks === 1 ? "stack" : "stacks"} in this dataset{time ? `, ${time} here` : ""}
    </p>
  );
}
