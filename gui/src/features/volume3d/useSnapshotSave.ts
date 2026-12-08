import { useState, type MutableRefObject } from "react";
import type { VolumeRenderer } from "./renderer";

/** "Save PNG" of the renderer's current view, downloaded as `<name> 3D.png`, with its busy and error state. */
export function useSnapshotSave(renderer: MutableRefObject<VolumeRenderer | null>, name: string) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const save = async () => {
    const r = renderer.current;
    if (!r) return;
    setSaving(true);
    setSaveError(null);
    try {
      const blob = await r.snapshot();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name.replace(/\.[^.]+$/, "")} 3D.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "The picture could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return { save, saving, saveError };
}
