import { ChevronDown } from "lucide-react";
import { ICON } from "@/components/icon";
import type { Analysis, AnalysisId } from "@/api/types";
import { Tooltip } from "@/components";
import { channelMismatch, sliceMismatch } from "./requests";
import s from "./AnalyzePanel.module.css";

/** The notebook's title, the chosen analysis, with a quiet "Change" menu at its right.
    The menu is the platform's own pop-up, laid over the word so it stays native and accessible. */
export function AnalysisPicker({ analyses, value, onChange, slices, channels }: { analyses: Analysis[]; value: AnalysisId; onChange: (id: AnalysisId) => void; slices?: number | null; channels?: number | null }) {
  const current = analyses.find((a) => a.id === value);
  // an analysis of depth on a single 2D image (or 2D coverage on a z-stack, Live/Dead on one channel) is greyed with why, never offered to fail later
  const unfit = (a: Analysis) => (a.id === value ? null : sliceMismatch(a, "", slices) ? (slices === 1 ? "needs a z-stack" : "needs 2D images") : channelMismatch(a, "", channels) ? "needs two channels" : null);
  return (
    <div className={s.head}>
      <Tooltip content={current?.summary} placement="bottom" className={s.titleTip}>
        <h2 className={s.title}>{current?.title}</h2>
      </Tooltip>
      <span className={s.change}>
        <span aria-hidden="true">Change</span>
        <ChevronDown {...ICON} aria-hidden="true" />
        {/* named with the word it shows (WCAG 2.5.3), so "Change" said aloud reaches it */}
        <select aria-label={`Change analysis, now ${current?.title ?? "none"}`} className={s.changeSelect} value={value} onChange={(e) => onChange(e.target.value as AnalysisId)}>
          {analyses.map((a) => (
            <option key={a.id} value={a.id} disabled={!!unfit(a)}>
              {unfit(a) ? `${a.title} (${unfit(a)})` : a.previewable ? a.title : `${a.title} (experiment only)`}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}
