import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { ICON } from "@/components/icon";
import { IconButton, useReturnFocus, wrapTab } from "@/components";
import { useApp } from "@/app/store";
import { LibraryPanel } from "./LibraryPanel";
import s from "./LibrarySheet.module.css";

/** The library, slid in from the left over the rail and the image. Escape, a click beside it,
    or opening a stack from it puts it away. `start` is the folder it opens on. It is modal: the
    page behind it is dimmed, so Tab wraps inside it and never walks into that page. The focus
    opens on its filter field (typing filters, ArrowDown reaches the list); the sheet itself only holds the dialog role. */
export function LibrarySheet({ start, onClose }: { start: string | null; onClose: () => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const stackPath = useApp((st) => st.stackPath);
  const opened = useRef(stackPath);
  useReturnFocus();

  useEffect(() => {
    if (stackPath !== opened.current) onClose();
  }, [stackPath, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className={s.beside} onPointerDown={onClose} aria-hidden="true" />
      <div
        ref={sheet}
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-label="Library"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (sheet.current) wrapTab(e.nativeEvent, sheet.current);
        }}
      >
        <LibraryPanel startFolder={start} focusFilter headAction={<IconButton size="sm" label="Close the library (Esc)" icon={<X {...ICON} />} onClick={onClose} />} />
      </div>
    </>
  );
}
