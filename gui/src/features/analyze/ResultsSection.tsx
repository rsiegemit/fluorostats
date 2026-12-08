import clsx from "clsx";
import type { AnalysisId, StackMeta } from "@/api/types";
import { Notice, Section, Skeleton } from "@/components";
import { hasPreview } from "./requests";
import { DepthResults, DomainsResults, Quant3DResults } from "./Results";
import type { usePreview } from "./usePreview";
import s from "./AnalyzePanel.module.css";

interface ResultsSectionProps {
  id: AnalysisId;
  preview: ReturnType<typeof usePreview>;
  warnings: string[];
  /** Whether the preview failed, which ends the wait for the first result. */
  failed: boolean;
  /** Whether there is a preview request to wait for. */
  requested: boolean;
  meta: StackMeta | undefined;
}

/** The live preview's results, dimmed while the next one computes; or why this analysis has none. */
export function ResultsSection({ id, preview, warnings, failed, requested, meta }: ResultsSectionProps) {
  return (
    <Section title="Results">
      {!hasPreview(id) ? (
        <Notice tone="info" title="No live preview for this analysis yet">
          It runs on a whole experiment: set it up here, then choose Run on experiment to assign stacks to conditions.
        </Notice>
      ) : (
        <div className={clsx(s.results, preview.computing && preview.result && s.stale)} aria-busy={preview.computing}>
          {warnings.map((w) => (
            <Notice key={w} tone="warn">
              {w}
            </Notice>
          ))}
          {preview.result?.kind === "domains" && <DomainsResults out={preview.result.out} meta={meta} />}
          {preview.result?.kind === "quant3d" && <Quant3DResults out={preview.result.out} />}
          {preview.result?.kind === "depth" && <DepthResults out={preview.result.out} />}
          {!preview.result && !failed && requested && (
            <div className={s.loading} aria-label="Waiting for the first preview">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} height={16} />
              ))}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
