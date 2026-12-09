import { useEffect, useRef } from "react";
import { useFormats, useRoots } from "@/api/hooks";
import type { FileFormat } from "@/api/types";
import type { PickerMode } from "@/features/library/FolderPicker";
import { rootOf } from "@/features/library/libraryModel";
import { host } from "./index";
import { refusal, stackExtensions } from "./openPaths";
import type { FileFilter } from "./types";

/** What the system's chooser asks for in each picker mode. */
export function chooserFor(mode: PickerMode["kind"], formats: FileFormat[]): { folder: true } | { folder: false; filter: FileFilter; multiple: boolean } {
  if (mode === "folder" || mode === "run") return { folder: true };
  if (mode === "table") return { folder: false, filter: { name: "Tables", extensions: ["csv"] }, multiple: false };
  return { folder: false, filter: { name: "Stacks", extensions: stackExtensions(formats) }, multiple: mode === "stacks" };
}

async function choose(title: string, mode: PickerMode["kind"], formats: FileFormat[], start: string | null | undefined): Promise<string[] | null> {
  const chooser = chooserFor(mode, formats);
  if (chooser.folder) {
    const path = await host.pickFolder({ title, start });
    return path ? [path] : null;
  }
  return host.pickFiles({ title, filter: chooser.filter, multiple: chooser.multiple, start });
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

  useEffect(() => {
    if (asked.current || !formats || !roots) return;
    asked.current = true;
    const allowed = mode.kind === "run" ? [...roots.roots, roots.workdir] : roots.roots;
    void choose(title, mode.kind, formats, start)
      .then((paths) => {
        if (!paths?.length) return onCancel();
        const outside = paths.find((p) => !rootOf(p, allowed));
        if (outside) {
          void host.notify(refusal({ kind: "outside", path: outside }, allowed)!);
          return onCancel();
        }
        deliver(mode, paths);
      })
      .catch(onCancel);
  }, [formats, roots, mode, title, start, onCancel]);

  return null;
}
