import { Disclosure, Notice } from "@/components";
import { liveReadout, positionCaveat, sizeLimitSaid, type SizeLimitNote } from "./labels";
import { LiveReadout } from "./LiveReadout";
import { PreviewStatus } from "./PreviewStatus";
import type { AnalysisId, PreviewOut } from "@/api/types";
import type { usePreview } from "./usePreview";
import s from "./AnalyzePanel.module.css";

interface PreviewHeaderProps {
  id: AnalysisId;
  preview: ReturnType<typeof usePreview>;
  error: { message: string; fix: string; detail?: string } | null;
  paused: string | null;
  /** What the last change did to the readout, in one sentence. */
  change: string | null;
}

/** Under the analysis's name: the preview's state, its key numbers, what the last change did, and why it failed if it did. */
export function PreviewHeader({ id, preview, error, paused, change }: PreviewHeaderProps) {
  // numbers from a channel guessed by position are marked as such where they are read, not only in the warnings below
  const caveat = positionCaveat(preview.result?.out.warnings);
  const out = preview.result?.out;
  const limited = out && "size_limit" in out && out.size_limit ? (out as PreviewOut & { size_limit: SizeLimitNote }) : null;
  return (
    <>
      <PreviewStatus startedAt={preview.startedAt} expected={preview.expected} timed={preview.timed} seconds={preview.result?.out.seconds ?? null} hasResult={!!preview.result} failed={!!error} onUpdate={preview.update} paused={paused} />
      {/* a preview that failed shows why once, below, never a row of numbers it has none of (r14 walk-3 L-k) */}
      {!(error && !preview.computing) && <LiveReadout rows={liveReadout(id, preview.result?.out ?? null)} computing={preview.computing || (!preview.result && !error)} stale={preview.stale} />}
      {caveat && <p className={s.changeSentence}>{caveat}</p>}
      {/* what the threshold found that the size limit then removed, beside the numbers it emptied (review r1b M1) */}
      {!preview.computing && limited && <p className={s.changeSentence}>{sizeLimitSaid(limited.size_limit, limited.shape[0] > 1)}</p>}
      {change && (
        <p className={s.changeSentence} aria-live="polite">
          {change}
        </p>
      )}
      {error && (
        <div className={s.failure}>
          <Notice tone="error" title="The preview could not be computed">
            {error.message} {error.fix}
            {error.detail && (
              <Disclosure summary="Details" openSummary="Hide details">
                <code>{error.detail}</code>
              </Disclosure>
            )}
          </Notice>
        </div>
      )}
    </>
  );
}
