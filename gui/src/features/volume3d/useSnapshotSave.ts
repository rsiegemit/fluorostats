import type { MutableRefObject } from "react";
import { downloadBlob, useSaveAction } from "@/lib/download";
import { fileStem } from "@/lib/format";
import type { VolumeRenderer } from "./renderer";

/** "Save PNG" of the renderer's current view, downloaded as `<name> 3D.png`, with its busy and error state. */
export function useSnapshotSave(renderer: MutableRefObject<VolumeRenderer | null>, name: string) {
  return useSaveAction(async () => {
    const r = renderer.current;
    if (!r) return;
    await downloadBlob(await r.snapshot(), `${fileStem(name)} 3D.png`);
  });
}
