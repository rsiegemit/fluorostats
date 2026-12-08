import type { MutableRefObject } from "react";
import { downloadBlob, useSaveAction } from "@/lib/download";
import type { VolumeRenderer } from "./renderer";

/** "Save PNG" of the renderer's current view, downloaded as `<name> 3D.png`, with its busy and error state. */
export function useSnapshotSave(renderer: MutableRefObject<VolumeRenderer | null>, name: string) {
  return useSaveAction(async () => {
    const r = renderer.current;
    if (!r) return;
    downloadBlob(await r.snapshot(), `${name.replace(/\.[^.]+$/, "")} 3D.png`);
  });
}
