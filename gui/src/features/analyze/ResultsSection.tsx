import clsx from "clsx";
import type { Analysis, Scalar, StackMeta } from "@/api/types";
import { asFinite } from "@/lib/format";
import { Notice, Section, Skeleton } from "@/components";
import { PreviewResults } from "./Results";
import { STALE_TEXT } from "./LiveReadout";
import type { usePreview } from "./usePreview";
import s from "./AnalyzePanel.module.css";
import { plainMessage } from "@/lib/plainMessage";
import { PLACEHOLDER } from "@/features/results/chartMargins";

interface ResultsSectionProps {
  analysis: Analysis;
  preview: ReturnType<typeof usePreview>;
  warnings: string[];
  /** Whether the preview failed, which ends the wait for the first result. */
  failed: boolean;
  /** Whether there is a preview request to wait for. */
  requested: boolean;
  meta: StackMeta | undefined;
}

/** The live preview's results, dimmed while the next one computes; or why this analysis has none. */
export function ResultsSection({ analysis, preview, warnings, failed, requested, meta }: ResultsSectionProps) {
  return (
    <Section title="Results">
      {!analysis.previewable ? (
        <Notice tone="info" title="No live preview for this analysis yet">
          It runs on a whole experiment: set it up here, then choose Set up the experiment to assign stacks to conditions.
        </Notice>
      ) : (
        <div className={clsx(s.results, preview.stale && s.stale)} aria-busy={preview.computing}>
          {/* never scrolled into view on its own: the panel opens on its headline, the numbers these qualify (r38 app-real R1) */}
          {warnings.map((w) => (
            <Notice key={w} tone="warn" live>
              {plainMessage(w)}
            </Notice>
          ))}
          {/* the slices the shown result was normalised to: its own request's, not the settings moved since */}
          {preview.stale && !preview.computing && <p className={s.changeSentence}>{STALE_TEXT}</p>}
          {preview.result && <PreviewResults result={preview.result} meta={meta} nSurface={asFinite(preview.resultRequest?.body.n_surface as Scalar)} />}
          {!preview.result && !failed && requested && (
            <div className={s.loading} role="status">
              <span className="visually-hidden">Waiting for the first preview</span>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} height={PLACEHOLDER.resultRow} />
              ))}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
