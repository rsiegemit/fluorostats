import clsx from "clsx";
import { FileQuestion, FileWarning, FileX } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { useEffect, useRef } from "react";
import { seen, useThumb } from "./thumbs";
import s from "./Thumb.module.css";

/** A thumbnail's size: a stack's tile (--tile), or a row's (--control-sm). */
export type ThumbSize = "tile" | "row";

/** Why a stack has no picture: its file is gone, the file is there but cannot be read, or it was read and the analysis cannot measure it (a 2D image for an analysis of depth, a flat stack). */
export type ThumbMark = "missing" | "unreadable" | "unmeasurable";

const MARKS = {
  missing: { Icon: FileQuestion, word: "Missing" },
  unreadable: { Icon: FileX, word: "Unreadable" },
  unmeasurable: { Icon: FileWarning, word: "Not measurable" },
} as const;

/** A stack's small picture; a breathing square while it is drawn, "No preview" when it cannot be; a missing or unreadable file's mark instead (never a broken picture). */
export function Thumb({ path, size, className, mark = null }: { path: string | null; size: ThumbSize; className?: string; mark?: ThumbMark | null }) {
  const src = useThumb(mark ? null : path);
  const shown = mark ? MARKS[mark] : null;
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!path || mark || src !== undefined || typeof IntersectionObserver === "undefined" || !box.current) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && seen(path));
    io.observe(box.current);
    return () => io.disconnect();
  }, [path, mark, src]);
  return (
    <span ref={box} className={clsx(s.thumb, s[size], src === undefined && !shown && s.waiting, src === null && !shown && s.none, shown && s.missing, className)} aria-hidden="true">
      {shown ? (
        <>
          <shown.Icon {...ICON_LG} />
          {size === "tile" && <span className={s.missingWord}>{shown.word}</span>}
        </>
      ) : src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        src === null && size === "tile" && "No preview"
      )}
    </span>
  );
}
