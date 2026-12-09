import { Notice } from "@/components";
import { liveReadout } from "./labels";
import { LiveReadout } from "./LiveReadout";
import { PreviewStatus } from "./PreviewStatus";
import type { AnalysisId } from "@/api/types";
import type { usePreview } from "./usePreview";
import s from "./AnalyzePanel.module.css";

interface PreviewHeaderProps {
  id: AnalysisId;
  preview: ReturnType<typeof usePreview>;
  error: { message: string; fix: string } | null;
  paused: string | null;
  /** What the last change did to the readout, in one sentence. */
  change: string | null;
}

/** Under the analysis's name: the preview's state, its key numbers, what the last change did, and why it failed if it did. */
export function PreviewHeader({ id, preview, error, paused, change }: PreviewHeaderProps) {
  return (
    <>
      <PreviewStatus startedAt={preview.startedAt} expected={preview.expected} seconds={preview.result?.out.seconds ?? null} hasResult={!!preview.result} failed={!!error} onUpdate={preview.update} paused={paused} />
      <LiveReadout rows={liveReadout(id, preview.result?.out ?? null)} computing={preview.computing} />
      {change && (
        <p className={s.changeSentence} aria-live="polite">
          {change}
        </p>
      )}
      {error && (
        <div className={s.failure}>
          <Notice tone="error" title="The preview could not be computed">
            {error.message} {error.fix}
          </Notice>
        </div>
      )}
    </>
  );
}
