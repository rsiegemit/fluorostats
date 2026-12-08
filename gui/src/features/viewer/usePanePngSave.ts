import { useState, type RefObject } from "react";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { savePanePng } from "./exportPng";
import type { Layout } from "./layout";

/** "Save view as PNG" for the viewer under `root`, with its busy and error state. */
export function usePanePngSave(root: RefObject<HTMLElement | null>, meta: StackMeta, layout: Layout, mip: boolean) {
  const index = useApp((st) => st.index);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    const stem = meta.name.replace(/\.[^.]+$/, "");
    const p0 = layout.panes[0]!;
    const where = mip ? `${p0.geo.colAxis}${p0.geo.rowAxis}-max-projection` : `${p0.axis}${index[p0.axis] + 1}`;
    try {
      await savePanePng(root.current!, p0, `${stem}_${where}.png`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return { save, saving, saveError };
}
