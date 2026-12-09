import { useCallback, useEffect, useState } from "react";
import { LibrarySheet } from "@/features/library/LibrarySheet";
import { RecentScreen } from "@/features/library/RecentScreen";
import { StackRail } from "@/features/library/StackRail";
import { Viewer } from "@/features/viewer/Viewer";
import { AnalyzePanel } from "@/features/analyze/AnalyzePanel";
import { dirname } from "@/lib/format";
import { useApp } from "./store";
import s from "./ExploreWorkspace.module.css";

/** ⌘O / Ctrl O opens the library. */
function useOpenFolderKey(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "o") return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

/** With a stack open: the rail of its folder, the stack, and the notebook of its analysis.
    With none: the folders and stacks opened before. The library slides in over either. */
export function ExploreWorkspace() {
  const stackPath = useApp((st) => st.stackPath);
  // the folder the library opens on, or false while it is away
  const [library, setLibrary] = useState<string | null | false>(false);
  const close = useCallback(() => setLibrary(false), []);
  const browse = useCallback(() => setLibrary(stackPath ? dirname(stackPath) : null), [stackPath]);
  useOpenFolderKey(browse);
  const sheet = library !== false && <LibrarySheet start={library} onClose={close} />;

  // The sheet keeps its place in both layouts, so opening a stack from it is seen (and puts it away).
  return (
    <div className={stackPath ? s.workspace : s.recent}>
      {sheet}
      {stackPath ? (
        <>
          <aside className={s.rail} aria-label="Stacks">
            <StackRail onLibrary={browse} />
          </aside>
          <section className={s.center} aria-label="Viewer">
            <Viewer />
          </section>
          <aside className={s.inspector} aria-label="Inspector">
            <AnalyzePanel />
          </aside>
        </>
      ) : (
        <RecentScreen onBrowse={setLibrary} />
      )}
    </div>
  );
}
