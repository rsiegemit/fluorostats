import clsx from "clsx";
import { useState } from "react";
import type { Analysis, AnalysisId } from "@/api/types";
import { Select } from "@/components";
import { hasPreview } from "./requests";
import s from "./AnalyzePanel.module.css";

/** The analysis as one compact menu (so the live readout and the core settings stay
    in view), with the chosen one's summary below: one line until the user opens it. */
export function AnalysisPicker({ analyses, value, onChange }: { analyses: Analysis[]; value: AnalysisId; onChange: (id: AnalysisId) => void }) {
  const [open, setOpen] = useState(false);
  const current = analyses.find((a) => a.id === value);
  return (
    <div className={s.picker}>
      <Select aria-label="Analysis" className={s.pickerSelect} value={value} onChange={(e) => onChange(e.target.value as AnalysisId)}>
        {analyses.map((a) => (
          <option key={a.id} value={a.id}>
            {hasPreview(a.id) ? a.title : `${a.title} (experiment only)`}
          </option>
        ))}
      </Select>
      {current && (
        <div className={clsx(s.summaryRow, open && s.summaryOpen)}>
          <p className={s.summary} id="analysis-summary">
            {current.summary}
          </p>
          <button type="button" className={s.summaryToggle} aria-expanded={open} aria-controls="analysis-summary" onClick={() => setOpen(!open)}>
            {open ? "Less" : "More"}
          </button>
        </div>
      )}
    </div>
  );
}
