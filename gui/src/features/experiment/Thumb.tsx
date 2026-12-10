import clsx from "clsx";
import { FileQuestion } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { useThumb } from "./thumbs";
import s from "./Thumb.module.css";

/** A thumbnail's size: a stack's tile (--tile), or a row's (--control-sm). */
export type ThumbSize = "tile" | "row";

/** A stack's small maximum projection: a breathing square while it is drawn, "No preview" when it cannot be, a missing file's mark when it is gone. */
export function Thumb({ path, channel = 0, size, className, missing = false }: { path: string | null; channel?: number; size: ThumbSize; className?: string; missing?: boolean }) {
  const src = useThumb(path, channel);
  return (
    <span className={clsx(s.thumb, s[size], src === undefined && !missing && s.waiting, src === null && !missing && s.none, missing && s.missing, className)} aria-hidden="true">
      {missing ? (
        <>
          <FileQuestion {...ICON_LG} />
          {size === "tile" && <span className={s.missingWord}>Missing</span>}
        </>
      ) : src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        src === null && size === "tile" && "No preview"
      )}
    </span>
  );
}
