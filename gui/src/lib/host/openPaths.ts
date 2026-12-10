// Opening paths the system handed over (the Open dialog, files dropped on the window,
// Open With and the Dock icon): a stack opens in Explore, a run's folder in Results, a
// dataset folder at its first stack in Explore (the library when it holds none). What
// each path is comes from the engine's own listing.

import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/api/client";
import { useQueryClient } from "@tanstack/react-query";
import { keys, useFormats, useRoots } from "@/api/hooks";
import type { FileFormat, Listing, Roots } from "@/api/types";
import { useApp } from "@/app/store";
import { isBlankName, naturalCompare, rootOf } from "@/features/library/libraryModel";
import { folderStacks } from "@/features/library/stackModel";
import { readRecent, RECENT_DATASETS_KEY, withRecent, writeRecent } from "@/features/jobs/paletteModel";
import { safeLocalStorage } from "../storage";
import { basename, dirname } from "../format";
import { host } from "./index";

export type OpenTarget =
  | { kind: "stack" | "folder" | "run"; path: string }
  | { kind: "outside" | "unreadable"; path: string };

/**
 * The folders that may be read once `paths`, chosen by the user in the system's dialog or dropped on
 * the window, are opened: in the desktop app the engine makes each one's folder readable (an external
 * drive, say) and remembers it; a browser keeps `roots`. A path the engine refuses stays outside.
 */
export async function rootsFor(paths: string[], desktop: boolean, roots: string[], grant: (paths: string[]) => Promise<Roots>): Promise<string[]> {
  if (!desktop) return roots;
  try {
    return (await grant(paths)).roots;
  } catch {
    return roots;
  }
}

/** Make chosen paths readable (`rootsFor`), keeping the app's list of folders current. */
export function useGrantChosen() {
  const queryClient = useQueryClient();
  return useCallback(
    async (paths: string[], roots: string[]) =>
      rootsFor(paths, host.desktop, roots, async (chosen) => {
        const granted = await api.grantRoots(chosen);
        queryClient.setQueryData(keys.roots, granted);
        return granted;
      }),
    [queryClient],
  );
}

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

/** A readable folder as the reader knows it: a home folder by that name (never the account's name), else its own name. */
const rootWords = (root: string) => (/^(\/Users|\/home|[A-Za-z]:\\Users)[\\/][^\\/]+[\\/]?$/.test(root) ? "your home folder" : `‘${basename(root)}’`);

/** Why a path cannot be opened, in words; null when it can. */
export function refusal(target: OpenTarget, roots: string[]): string | null {
  if (target.kind === "outside") {
    const names = roots.map(rootWords);
    const where = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names.join("");
    return `‘${basename(target.path)}’ is outside ${where}; FluoroStats can open files and folders only inside ${roots.length === 1 ? "it" : "those"}.`;
  }
  if (target.kind === "unreadable") return `${basename(target.path)} is not a stack or a folder FluoroStats can open.`;
  return null;
}

/** The extensions a file chooser offers for stacks, without dots: every format with its reader installed. */
export function stackExtensions(formats: FileFormat[]): string[] {
  const all = formats.filter((f) => !f.reader_missing).flatMap((f) => f.extensions.map((e) => e.replace(/^\./, "")));
  // the system's choosers match one extension ("tif" covers "ome.tif")
  return [...new Set(all.filter((e) => !e.includes(".")))];
}

/** The stack a dataset folder opens at: its own first stack (not a blank), else the first of its
    first sub-folder (a dataset holds one folder per condition); null when neither holds one. */
export async function firstStackOf(folder: string, list: (folder: string) => Promise<Listing>): Promise<string | null> {
  const first = (l: Listing) => {
    const stacks = folderStacks(l.entries);
    return (stacks.find((e) => !isBlankName(e.path)) ?? stacks[0])?.path ?? null;
  };
  const top = await list(folder);
  const own = first(top);
  if (own) return own;
  const sub = top.entries.filter((e) => e.kind === "folder").sort((a, b) => naturalCompare(a.name, b.name))[0];
  return sub ? first(await list(sub.path)) : null;
}

/** Open paths from the system: the first that can be opened, or say why none can. */
export function useOpenPaths() {
  const navigate = useNavigate();
  const openStack = useApp((st) => st.openStack);
  const roots = useRoots().data?.roots;
  const grant = useGrantChosen();

  return useCallback(
    async (paths: string[]) => {
      // what the user chose here is theirs to open, wherever it is: the app makes it readable first
      const rootList = await grant(paths, roots ?? (await api.roots()).roots);
      const target = chooseTarget(await Promise.all(paths.map((p) => targetOf(p, rootList, api.files))));
      if (!target) return;
      const refused = refusal(target, rootList);
      if (refused) return void host.notify(refused);
      if (target.kind === "stack") {
        openStack(target.path);
        navigate("/");
      } else if (target.kind === "run") navigate(`/results?path=${encodeURIComponent(target.path)}`);
      else {
        // a dataset opens at its first stack, not in a second chooser; Open Recent lists the dataset, not that stack's condition
        const storage = safeLocalStorage();
        writeRecent(storage, withRecent(readRecent(storage, RECENT_DATASETS_KEY), target.path), RECENT_DATASETS_KEY);
        const stack = await firstStackOf(target.path, api.files).catch(() => null);
        if (stack) {
          openStack(stack);
          navigate("/");
        } else navigate("/", { state: { library: target.path } });
      }
    },
    [roots, grant, openStack, navigate],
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
