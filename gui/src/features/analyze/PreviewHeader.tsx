import { Notice } from "@/components";
import { liveReadout } from "./labels";
import { LiveReadout } from "./LiveReadout";
import { PreviewStatus } from "./PreviewStatus";
import type { AnalysisId } from "@/api/types";
import type { usePreview } from "./usePreview";
import s from "./AnalyzePanel.module.css";

/** What pins above the settings: the preview's status and key numbers, and why it failed if it did. */
export function PreviewHeader({ id, preview, error, paused }: { id: AnalysisId; preview: ReturnType<typeof usePreview>; error: { message: string; fix: string } | null; paused: string | null }) {
  return (
    <>
      <div className={s.pinned}>
        <PreviewStatus startedAt={preview.startedAt} expected={preview.expected} seconds={preview.result?.out.seconds ?? null} hasResult={!!preview.result} failed={!!error} onUpdate={preview.update} paused={paused} />
        <LiveReadout rows={liveReadout(id, preview.result?.out ?? null)} computing={preview.computing} />
      </div>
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
