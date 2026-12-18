import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, isDataFolderRefusal } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Manifest } from "@/api/types";
import { basename, dirname } from "@/lib/format";
import { downloadBlob } from "@/lib/download";
import { host } from "@/lib/host";
import type { ManifestKind } from "./manifest";
import { dataFolder, defaultSavePath, SAVE_NAME } from "./naming";
import type { Draft } from "./draft";

/** `ask`: the server's question, naming the folder, when the path lies in the folders the stacks are read from. */
export type SaveState = { open: false } | { open: true; path: string; busy: boolean; done: string | null; error: string | null; ask?: string | null };

/** The "Save experiment" row: its state, and writing the manifest to the chosen path.
    `runsFolder` (the app's runs) is where the path starts, never the data. A folder the
    stacks are read from is written only once the user agrees (`doSave(true)`). */
export function useSaveExperiment(manifestKind: ManifestKind | null, manifest: Manifest | null, draft: Draft, runsFolder: string | null) {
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
      setSave({ ...save, busy: false, done: null, error: refused ? null : (e instanceof Error ? e.message : String(e)), ask: refused ? e.message : null });
    }
  };

  // the desktop app: the system's Save sheet, named after the dataset, opening outside the data (the shell asks
  // before a save into it, and never starts the next one there); a browser: the path row
  const saveNative = async () => {
    if (!manifestKind || !manifest) return;
    const folder = dataFolder(draft);
    try {
      await downloadBlob(new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" }), folder ? `${basename(folder)} experiment.json` : SAVE_NAME);
    } catch (e) {
      void host.notify(`The experiment could not be saved: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };
  const toggle = () =>
    host.desktop ? void saveNative() : setSave(save.open ? { open: false } : { open: true, path: defaultSavePath(draft, runsFolder) ?? "", busy: false, done: null, error: null });

  return { save, setSave, doSave, toggle };
}
