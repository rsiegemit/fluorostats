import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { ICON, ICON_LG } from "@/components/icon";
import { basename, dirname } from "../format";
import { SAVED_EVENT } from "../download";
import { host } from "./index";
import s from "./SavedNotice.module.css";

const SHOWN_MS = 6000;

/** "Saved <file> in <folder>", with Show in Finder, for a moment after each save in the desktop app. */
export function SavedNotice() {
  const [path, setPath] = useState<string | null>(null);

  useEffect(() => {
    const onSaved = (e: Event) => setPath((e as CustomEvent<string>).detail);
    window.addEventListener(SAVED_EVENT, onSaved);
    return () => window.removeEventListener(SAVED_EVENT, onSaved);
  }, []);
  useEffect(() => {
    if (!path) return;
    const t = window.setTimeout(() => setPath(null), SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [path]);

  return (
    <div className={s.region} role="status" aria-live="polite">
      {path && (
        <div className={s.notice}>
          <Check {...ICON_LG} className={s.icon} aria-hidden="true" />
          <p className={s.line}>
            Saved <strong>{basename(path)}</strong> in {basename(dirname(path))}
          </p>
          {host.revealLabel && (
            <button type="button" className={s.action} onClick={() => void host.reveal(path)}>
              {host.revealLabel}
            </button>
          )}
          <button type="button" className={s.close} aria-label="Dismiss" onClick={() => setPath(null)}>
            <X {...ICON} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
