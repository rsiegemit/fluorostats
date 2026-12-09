import { useEffect, useState } from "react";
import { CircleAlert, X } from "lucide-react";
import { ICON, ICON_LG } from "@/components/icon";
import { missingText } from "../missing";
import s from "./SavedNotice.module.css";

/** The event that names a file or folder the app could not reopen (its path in `detail`). */
export const MISSING_EVENT = "fluorostats:missing";

/** Say, once, that `path` was not reopened because it is gone. */
export const announceMissing = (path: string) => window.dispatchEvent(new CustomEvent<string>(MISSING_EVENT, { detail: path }));

/** How long the notice stays: long enough to read a name and a place, then it goes. */
const SHOWN_MS = 12000;

/** "t1 is missing (last seen in Gels › Treated)": what the restored session could not reopen, as a notice, not an error screen. */
export function MissingNotice() {
  const [paths, setPaths] = useState<string[]>([]);

  useEffect(() => {
    const onMissing = (e: Event) => setPaths((p) => [...new Set([...p, (e as CustomEvent<string>).detail])]);
    window.addEventListener(MISSING_EVENT, onMissing);
    return () => window.removeEventListener(MISSING_EVENT, onMissing);
  }, []);
  useEffect(() => {
    if (!paths.length) return;
    const t = window.setTimeout(() => setPaths([]), SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [paths]);

  return (
    <div className={s.region} role="status" aria-live="polite">
      {paths.length > 0 && (
        <div className={s.notice}>
          <CircleAlert {...ICON_LG} className={s.icon} aria-hidden="true" />
          <p className={s.line} title={paths.join("\n")}>
            {paths.map(missingText).join("; ")}. {paths.length === 1 ? "It was" : "They were"} not reopened.
          </p>
          <button type="button" className={s.close} aria-label="Dismiss" onClick={() => setPaths([])}>
            <X {...ICON} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
