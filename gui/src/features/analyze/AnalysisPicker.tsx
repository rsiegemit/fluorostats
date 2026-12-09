import { ChevronDown } from "lucide-react";
import { ICON } from "@/components/icon";
import type { Analysis, AnalysisId } from "@/api/types";
import { Tooltip } from "@/components";
import s from "./AnalyzePanel.module.css";

/** The notebook's title, the chosen analysis, with a quiet "Change" menu at its right.
    The menu is the platform's own pop-up, laid over the word so it stays native and accessible. */
export function AnalysisPicker({ analyses, value, onChange }: { analyses: Analysis[]; value: AnalysisId; onChange: (id: AnalysisId) => void }) {
  const current = analyses.find((a) => a.id === value);
  return (
    <div className={s.head}>
      <Tooltip content={current?.summary} placement="bottom" className={s.titleTip}>
        <h2 className={s.title}>{current?.title}</h2>
      </Tooltip>
      <span className={s.change}>
        <span aria-hidden="true">Change</span>
        <ChevronDown {...ICON} aria-hidden="true" />
        <select aria-label="Analysis" className={s.changeSelect} value={value} onChange={(e) => onChange(e.target.value as AnalysisId)}>
          {analyses.map((a) => (
            <option key={a.id} value={a.id}>
              {a.previewable ? a.title : `${a.title} (experiment only)`}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}
