// Opening paths the system handed over (the Open dialog, files dropped on the window):
// a stack opens in Explore, a run's folder in Results, any other folder as the dataset
// the library shows. What each path is comes from the engine's own listing.

import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/api/client";
import { useFormats, useRoots } from "@/api/hooks";
import type { FileFormat, Listing } from "@/api/types";
import { useApp } from "@/app/store";
import { rootOf } from "@/features/library/libraryModel";
import { basename, dirname } from "../format";
import { host } from "./index";

export type OpenTarget =
  | { kind: "stack" | "folder" | "run"; path: string }
  | { kind: "outside" | "unreadable"; path: string };

/** What `path` is, as the engine lists it in its folder. */
export async function targetOf(path: string, roots: string[], list: (folder: string) => Promise<Listing>): Promise<OpenTarget> {
  if (!rootOf(path, roots)) return { kind: "outside", path };
  try {
    const entry = (await list(dirname(path))).entries.find((e) => e.path === path);
    if (entry?.kind === "volume" || entry?.kind === "image") return { kind: "stack", path };
    if (entry?.kind === "folder" || entry?.kind === "run") return { kind: entry.kind, path };
  } catch {
    /* the folder cannot be listed: said below */
  }
  return { kind: "unreadable", path };
}

/** The one target to open among several dropped: a stack first, then a run, then a folder; else the first refusal. */
export function chooseTarget(targets: OpenTarget[]): OpenTarget | null {
  for (const kind of ["stack", "run", "folder"] as const) {
    const hit = targets.find((t) => t.kind === kind);
    if (hit) return hit;
  }
  return targets[0] ?? null;
}

/** Why a path cannot be opened, in words; null when it can. */
export function refusal(target: OpenTarget, roots: string[]): string | null {
  if (target.kind === "outside") return `FluoroStats can open files in ${roots.map(basename).join(", ")}; ${basename(target.path)} is elsewhere.`;
  if (target.kind === "unreadable") return `${basename(target.path)} is not a stack or a folder FluoroStats can open.`;
  return null;
}

/** The extensions a file chooser offers for stacks, without dots: every format with its reader installed. */
export function stackExtensions(formats: FileFormat[]): string[] {
  const all = formats.filter((f) => !f.reader_missing).flatMap((f) => f.extensions.map((e) => e.replace(/^\./, "")));
  // the system's choosers match one extension ("tif" covers "ome.tif")
  return [...new Set(all.filter((e) => !e.includes(".")))];
}

/** Open paths from the system: the first that can be opened, or say why none can. */
export function useOpenPaths() {
  const navigate = useNavigate();
  const openStack = useApp((st) => st.openStack);
  const roots = useRoots().data?.roots;

  return useCallback(
    async (paths: string[]) => {
      const rootList = roots ?? (await api.roots()).roots;
      const target = chooseTarget(await Promise.all(paths.map((p) => targetOf(p, rootList, api.files))));
      if (!target) return;
      const refused = refusal(target, rootList);
      if (refused) return void host.notify(refused);
      if (target.kind === "stack") {
        openStack(target.path);
        navigate("/");
      } else if (target.kind === "run") navigate(`/results?path=${encodeURIComponent(target.path)}`);
      else navigate("/", { state: { library: target.path } });
    },
    [roots, openStack, navigate],
  );
}

/** The system's choosers for a dataset folder or a stack, then open what was chosen (the desktop app; a browser has none). */
export function usePickers() {
  const open = useOpenPaths();
  const { data: formats } = useFormats();
  const stackPath = useApp((st) => st.stackPath);
  const folderPath = useApp((st) => st.folderPath);
  const start = folderPath ?? (stackPath ? dirname(stackPath) : null);

  const pickFolder = useCallback(async () => {
    const path = await host.pickFolder({ title: "Open a dataset folder", start });
    if (path) await open([path]);
  }, [open, start]);

  const pickStack = useCallback(async () => {
    const paths = await host.pickFiles({ title: "Open a stack", filter: { name: "Stacks", extensions: stackExtensions(formats ?? []) }, start });
    if (paths?.length) await open(paths);
  }, [open, formats, start]);

  return { pickFolder, pickStack };
}
