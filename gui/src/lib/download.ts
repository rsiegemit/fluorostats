import { useState } from "react";
import { host } from "./host";

/** Fired with the saved file's path after a save in the desktop app (SavedNotice shows it). */
export const SAVED_EVENT = "fluorostats:saved";

/** What saving a file is called where the interface runs: an app saves, a browser downloads. */
export const SAVE_VERB = host.desktop ? "Save" : "Download";

function announce(saved: string | null): void {
  if (saved && host.desktop) window.dispatchEvent(new CustomEvent<string>(SAVED_EVENT, { detail: saved }));
}

/** Save `blob` as `filename`: the system's Save dialog in the desktop app, a download in a browser. */
export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  announce(await host.saveFile(blob, filename));
}

/** Save the file the engine serves at `url` as `filename`. */
export async function downloadUrl(url: string, filename: string): Promise<void> {
  announce(await host.saveUrl(url, filename));
}

/** A save button's state: `save` runs `task`; `saving` while it runs, `saveError` when it failed. */
export function useSaveAction(task: () => Promise<void>) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await task();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  return { save, saving, saveError };
}
