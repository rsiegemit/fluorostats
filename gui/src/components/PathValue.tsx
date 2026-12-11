import clsx from "clsx";
import { basename, middlePath } from "@/lib/format";
import { host } from "@/lib/host";
import { useCopy } from "@/lib/useCopy";
import { Button } from "./Button";
import s from "./PathValue.module.css";

/** A file or folder as a value: its name (or, `show="path"`, its path cut in the middle), the whole path in its
    tooltip, and the two things a path is for: the host's Reveal (Show in Finder) and Copy path. */
export function PathValue({ path, show = "name", className }: { path: string; show?: "name" | "path"; className?: string }) {
  const { copy, label } = useCopy();
  return (
    <span className={clsx(s.value, className)}>
      <span className={s.text} title={path} data-selectable="">
        {show === "name" ? basename(path) : middlePath(path)}
      </span>
      <span className={s.actions}>
        {host.revealLabel && (
          <Button size="sm" variant="quiet" onClick={() => void host.reveal(path)}>
            {host.revealLabel}
          </Button>
        )}
        <Button size="sm" variant="quiet" onClick={() => void copy(path)}>
          {label("Copy path")}
        </Button>
      </span>
    </span>
  );
}
