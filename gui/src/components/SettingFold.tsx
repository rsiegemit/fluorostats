import { useId, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { ICON } from "./icon";
import s from "./SettingsForm.module.css";

interface SettingFoldProps {
  label: string;
  /** What the settings under it have come to, said beside its name ("2 changed"); nothing when they are as they began. */
  note?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/** A labelled group of settings that opens and closes: its name, and beside it how many of its settings were changed or set
    by the app, so a closed group still says whether anything under it moved. Its settings keep their values while it is
    closed; they are not in the page, nor in the tab order, until it opens. */
export function SettingFold({ label, note, open, onToggle, children }: SettingFoldProps) {
  const body = useId();
  return (
    <div className={s.fold}>
      <button type="button" className={s.foldHead} aria-expanded={open} aria-controls={open ? body : undefined} onClick={onToggle}>
        <ChevronRight {...ICON} className={open ? s.foldOpen : undefined} aria-hidden="true" />
        <span className={s.foldName}>{label}</span>
        {note && <span className={s.foldNote}>{note}</span>}
      </button>
      {open && (
        <div id={body} role="group" aria-label={label} className={s.foldBody}>
          {children}
        </div>
      )}
    </div>
  );
}
