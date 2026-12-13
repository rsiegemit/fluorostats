import { useEffect, useRef } from "react";
import { useFormats, useRoots } from "@/api/hooks";
import type { FileFormat } from "@/api/types";
import type { PickerMode } from "@/features/library/FolderPicker";
import { rootOf } from "@/features/library/libraryModel";
import { host } from "./index";
import { GrantUnanswered, refusal, stackExtensions, useGrantChosen } from "./openPaths";
import { safeLocalStorage } from "@/lib/storage";
import type { FileFilter } from "./types";

/** What the system's chooser asks for in each picker mode. */
export function chooserFor(mode: PickerMode["kind"], formats: FileFormat[]): { folder: true } | { folder: false; filter: FileFilter; multiple: boolean } {
  if (mode === "folder" || mode === "run") return { folder: true };
  if (mode === "table") return { folder: false, filter: { name: "Tables", extensions: ["csv"] }, multiple: false };
  return { folder: false, filter: { name: "Stacks", extensions: stackExtensions(formats) }, multiple: mode === "stacks" };
}

/** The word on the chooser's button for a folder to put results in: it is chosen, not opened (r13 desktop R17). */
export const CHOOSE_PROMPT = "Choose";

async function choose(title: string, mode: PickerMode, formats: FileFormat[], start: string | null | undefined): Promise<string[] | null> {
  const chooser = chooserFor(mode.kind, formats);
  if (chooser.folder) {
    // a folder picked to put something in (its in-app button says so: "Save in")
    const destination = mode.kind === "folder" && !!mode.action;
    const path = await host.pickFolder({ title, start, ...(destination ? { prompt: CHOOSE_PROMPT } : {}) });
    return path ? [path] : null;
  }
  return host.pickFiles({ title, filter: chooser.filter, multiple: chooser.multiple, start });
}

/** The folder a run's results were last put in from the system's chooser, remembered for the next. */
export const LAST_OUTPUT_KEY = "fluorostats.lastOutputFolder";

const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder.replace(/\/$/, "")}/`);

/**
 * Where the chooser opens. Choosing where a run writes (`data` set), never in the data it reads: the folder asked
 * for when it is outside the data, else the last folder chosen for results, else `fallback` (Documents); the
 * system would otherwise open in its last folder, the dataset just opened.
 */
export function chooserStart(mode: PickerMode, start: string | null | undefined, last: string | null, fallback: string | null): string | null {
  const data = mode.kind === "folder" ? mode.data : null;
  if (!data) return start ?? null;
  return [start, last, fallback].find((p): p is string => !!p && !inside(p, data)) ?? null;
}

function deliver(mode: PickerMode, paths: string[]): void {
  if (mode.kind === "stacks") mode.onPick(paths);
  else mode.onPick(paths[0]!);
}

/** FolderPicker in the desktop app: the system's chooser, opened once; nothing shows in the page. */
export function NativePicker({ title, mode, start, onCancel }: { title: string; mode: PickerMode; start?: string | null; onCancel: () => void }) {
  const asked = useRef(false);
  const { data: formats } = useFormats();
  const { data: roots } = useRoots();
  const grant = useGrantChosen();

  useEffect(() => {
    if (asked.current || !formats || !roots) return;
    asked.current = true;
    // only a results chooser remembers its folder
    const store = mode.kind === "folder" && mode.data ? safeLocalStorage() : undefined;
    const last = store?.getItem(LAST_OUTPUT_KEY) ?? null;
    void choose(title, mode, formats, chooserStart(mode, start, last, roots.start ?? null))
      .then(async (paths) => {
        if (!paths?.length) return onCancel();
        // chosen in the system's dialog: readable wherever it is (an external drive)
        const granted = await grant(paths, roots.roots);
        const allowed = mode.kind === "run" ? [...granted, roots.workdir] : granted;
        const outside = paths.find((p) => !rootOf(p, allowed));
        if (outside) {
          void host.notify(refusal({ kind: "outside", path: outside }, allowed)!);
          return onCancel();
        }
        if (store && mode.kind === "folder" && mode.data && !inside(paths[0]!, mode.data)) {
          try {
            store.setItem(LAST_OUTPUT_KEY, paths[0]!);
          } catch {
            /* storage blocked: the next chooser opens in Documents */
          }
        }
        deliver(mode, paths);
      })
      .catch((e: unknown) => {
        // a choice the engine could not make readable is said so, never dropped without a word
        if (e instanceof GrantUnanswered) void host.notify(e.message);
        onCancel();
      });
  }, [formats, roots, grant, mode, title, start, onCancel]);

  return null;
}
