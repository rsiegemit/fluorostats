import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { ICON, ICON_LG } from "@/components/icon";
import { basename, dirname } from "../format";
import { SAVED_EVENT } from "../download";
import { host } from "./index";
import s from "./SavedNotice.module.css";

const SHOWN_MS = 6000;
/** The most characters of the folder's name the notice shows; a longer one loses its middle. */
const FOLDER_CHARS = 36;

/** "a long na…me end": `text` within `max` characters, its middle left out. */
export function middleTruncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - (max - 1 - head))}`;
}

/** A saved file as Finder names it, with its extension ("Structures per mm³.png"), whole: the notice wraps it, so
    files that differ only inside a long name are told apart. */
export const savedName = (path: string) => basename(path);

/** The folder a file was saved in, by its name ("figures"), its middle left out when long. */
export const savedFolder = (path: string) => middleTruncate(basename(dirname(path)), FOLDER_CHARS);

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
          <p className={s.line} title={path}>
            Saved <strong>{savedName(path)}</strong>
            {savedFolder(path) && ` in ${savedFolder(path)}`}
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
