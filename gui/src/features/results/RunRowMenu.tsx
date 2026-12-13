import type { RefObject } from "react";
import { api } from "@/api/client";
import type { Job } from "@/api/types";
import { Popover } from "@/components";
import { host } from "@/lib/host";
import { downloadUrl } from "@/lib/download";
import { ZIP_LABEL } from "./RunIndex";
import { zipName } from "./runSaveName";
import s from "@/features/library/FileList.module.css";

export interface RunMenuItem {
  key: string;
  label: string;
  run: () => void;
}

/** What a run row's right-click menu offers, as Finder's does for a file: open it, show its folder (in the desktop app), save it
    whole, as a .zip named `name` (the run's shown title, never its folder's "output": r14 desktop X18). */
export function runRowItems(job: Pick<Job, "id" | "output_dir" | "status">, name: string, open: () => void, revealLabel: string | null = host.revealLabel): RunMenuItem[] {
  const done = job.status === "succeeded";
  return [
    { key: "open", label: "Open", run: open },
    ...(revealLabel && job.output_dir ? [{ key: "reveal", label: revealLabel, run: () => void host.reveal(job.output_dir) }] : []),
    ...(done ? [{ key: "zip", label: ZIP_LABEL, run: () => void downloadUrl(api.runZipUrl(job.output_dir, zipName(name)), zipName(name)) }] : []),
  ];
}

/** A run row's right-click menu, at the row. */
export function RunRowMenu({ anchor, label, items, onClose }: { anchor: RefObject<HTMLElement>; label: string; items: RunMenuItem[]; onClose: () => void }) {
  return (
    <Popover anchor={anchor} onClose={onClose} label={label} role="menu" className={s.menu}>
      <div onClick={(ev) => ev.stopPropagation()}>
        {items.map((i) => (
          <button
            key={i.key}
            type="button"
            role="menuitem"
            className={s.menuItem}
            onClick={() => {
              onClose();
              i.run();
            }}
          >
            {i.label}
          </button>
        ))}
      </div>
    </Popover>
  );
}
