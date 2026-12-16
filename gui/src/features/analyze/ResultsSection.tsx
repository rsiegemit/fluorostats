import { useEffect, useRef } from "react";
import clsx from "clsx";
import type { Analysis, Scalar, StackMeta } from "@/api/types";
import { asFinite } from "@/lib/format";
import { Notice, Section, Skeleton } from "@/components";
import { PreviewResults } from "./Results";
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

/** A warning under Results. One the window's bottom or the sticky footer cuts through is scrolled whole into view as it
    appears, so what qualifies the numbers above is never half hidden (a short window, r37 desktop-window); one wholly
    below the window, or above it, is left to the reader's scroll. */
function Warning({ text }: { text: string }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const top = row.current?.getBoundingClientRect().top ?? -1;
    if (top >= 0 && top < window.innerHeight) row.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <div ref={row}>
      <Notice tone="warn" live>
        {plainMessage(text)}
      </Notice>
    </div>
  );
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
        <div className={clsx(s.results, preview.computing && preview.result && s.stale)} aria-busy={preview.computing}>
          {warnings.map((w) => (
            <Warning key={w} text={w} />
          ))}
          {/* the slices the shown result was normalised to: its own request's, not the settings moved since */}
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
