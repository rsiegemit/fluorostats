import type { RefObject } from "react";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { useSaveAction } from "@/lib/download";
import { fileStem } from "@/lib/format";
import { savePanePng } from "./exportPng";
import type { Layout } from "./layout";

/** "Save view as PNG" for the viewer under `root`, with its busy and error state. */
export function usePanePngSave(root: RefObject<HTMLElement | null>, meta: StackMeta, layout: Layout, mip: boolean) {
  const index = useApp((st) => st.index);
  return useSaveAction(async () => {
    const stem = fileStem(meta.name);
    const p0 = layout.panes[0]!;
    const where = mip ? `${p0.geo.colAxis}${p0.geo.rowAxis}-max-projection` : `${p0.axis}${index[p0.axis] + 1}`;
    await savePanePng(root.current!, p0, `${stem}_${where}.png`);
  });
}
