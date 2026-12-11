import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isDataFolderRefusal } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Manifest } from "@/api/types";
import { dirname } from "@/lib/format";
import type { ManifestKind } from "./manifest";
import type { Draft } from "./model";
import { defaultSavePath } from "./naming";

/** `ask`: the server's question, naming the folder, when the path lies in the folders the stacks are read from. */
export type SaveState = { open: false } | { open: true; path: string; busy: boolean; done: string | null; error: string | null; ask?: string | null };

/** The "Save experiment" row: its state, and writing the manifest to the chosen path.
    `fallbackFolder` is where the path starts when the stacks give no folder. A folder the
    stacks are read from is written only once the user agrees (`doSave(true)`). */
export function useSaveExperiment(manifestKind: ManifestKind | null, manifest: Manifest | null, draft: Draft, fallbackFolder: string | null) {
  const queryClient = useQueryClient();
  const [save, setSave] = useState<SaveState>({ open: false });

  const doSave = async (agreed = false) => {
    if (!save.open || !manifestKind || !manifest) return;
    setSave({ ...save, busy: true, error: null, done: null, ask: null });
    try {
      const out = await api.saveManifest(manifestKind, manifest, save.path, agreed ? dirname(save.path) : null);
      setSave({ ...save, busy: false, done: out.path, error: null, ask: null });
      void queryClient.invalidateQueries({ queryKey: keys.files(dirname(out.path)) });
    } catch (e) {
      const refused = isDataFolderRefusal(e);
      setSave({ ...save, busy: false, done: null, error: refused ? null : (e as Error).message, ask: refused ? e.message : null });
    }
  };

  const toggle = () => setSave(save.open ? { open: false } : { open: true, path: defaultSavePath(draft, fallbackFolder) ?? "", busy: false, done: null, error: null });

  return { save, setSave, doSave, toggle };
}
