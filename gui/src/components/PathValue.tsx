import clsx from "clsx";
import { PATH_CHARS, basename, middlePath } from "@/lib/format";
import { host } from "@/lib/host";
import { useCopy } from "@/lib/useCopy";
import { Button } from "./Button";
import s from "./PathValue.module.css";

/** A long path cut one way for every row, whatever its length: its first folder, then "…", then its last folder
    ("/Users/…/Gel study"), so rows of folders line up and read alike, never one cut after its second folder and the
    next after its first. A path that fits is shown whole. */
export function elidedPath(path: string, always = false): string {
  if (!always && path.length <= PATH_CHARS) return path;
  const sep = path.includes("/") ? "/" : "\\";
  const parts = path.split(/[\\/]/);
  const last = parts.pop() || path;
  const first = parts.find(Boolean);
  const lead = path.startsWith(sep) ? sep : "";
  return first && parts.filter(Boolean).length > 1 ? `${lead}${first}${sep}…${sep}${last}` : middlePath(path, PATH_CHARS);
}

/** A file or folder as a value: its name (or, `show="path"`, its path cut in the middle), the whole path in its
    tooltip, and the two things a path is for: the host's Reveal (Show in Finder) and Copy path. */
/** `elide`: cut the path's middle even when it fits, so a list of folders reads alike ("/Users/…/name" each: r13 aes X17). */
export function PathValue({ path, show = "name", className, elide = false }: { path: string; show?: "name" | "path"; className?: string; elide?: boolean }) {
  const { copy, label } = useCopy();
  // a path keeps its last folder whole however narrow: only the part before it gives way to "…"
  const shown = show === "name" ? basename(path) : elidedPath(path, elide);
  // the tail keeps its separator, so a cut head reads "/Users/me/…/gui", never "…gui"
  const name = shown.slice(Math.max(0, shown.length - basename(shown).length - 1));
  const head = shown.slice(0, shown.length - name.length);
  // each button names its item, so a list of paths (Settings' folders) never reads as identical "Copy path" buttons (r13 a11y L6)
  const item = basename(path) || path;
  return (
    <span className={clsx(s.value, className)}>
      <span className={s.text} title={path} data-selectable="">
        {show === "name" ? (
          shown
        ) : (
          <>
            <span className={s.head}>{head}</span>
            <span className={s.tail}>{name}</span>
          </>
        )}
      </span>
      <span className={s.actions}>
        {host.revealLabel && (
          <Button size="sm" variant="quiet" aria-label={`${host.revealLabel}: ${item}`} onClick={() => void host.reveal(path)}>
            {host.revealLabel}
          </Button>
        )}
        <Button size="sm" variant="quiet" aria-label={`${label("Copy path")}: ${item}`} onClick={() => void copy(path)}>
          {label("Copy path")}
        </Button>
      </span>
    </span>
  );
}
