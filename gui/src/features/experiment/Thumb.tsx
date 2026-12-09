import clsx from "clsx";
import { useThumb } from "./thumbs";
import s from "./Thumb.module.css";

/** A thumbnail's size: a stack's tile (--tile), or a row's (--control-sm). */
export type ThumbSize = "tile" | "row";

/** A stack's small maximum projection; an empty square while it is drawn or when it cannot be. */
export function Thumb({ path, channel = 0, size, className }: { path: string | null; channel?: number; size: ThumbSize; className?: string }) {
  const src = useThumb(path, channel);
  return (
    <span className={clsx(s.thumb, s[size], src === undefined && s.waiting, className)} aria-hidden="true">
      {src && <img src={src} alt="" draggable={false} />}
    </span>
  );
}
