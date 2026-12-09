import clsx from "clsx";
import { useThumb } from "./thumbs";
import s from "./Thumb.module.css";

/** A stack's small maximum projection; an empty square while it is drawn or when it cannot be. */
export function Thumb({ path, channel = 0, size, className }: { path: string | null; channel?: number; size: number; className?: string }) {
  const src = useThumb(path, channel);
  return (
    <span className={clsx(s.thumb, src === undefined && s.waiting, className)} style={{ width: size, height: size }} aria-hidden="true">
      {src && <img src={src} alt="" draggable={false} />}
    </span>
  );
}
