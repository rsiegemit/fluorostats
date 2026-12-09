import { useCallback, useState } from "react";
import { LibrarySheet } from "@/features/library/LibrarySheet";
import { RecentScreen } from "@/features/library/RecentScreen";
import { StackRail } from "@/features/library/StackRail";
import { CompareView } from "@/features/viewer/CompareView";
import { Viewer } from "@/features/viewer/Viewer";
import { AnalyzePanel } from "@/features/analyze/AnalyzePanel";
import { dirname } from "@/lib/format";
import { useModKey } from "@/lib/useModKey";
import { useApp } from "./store";
import s from "./ExploreWorkspace.module.css";

/** With a stack open: the rail of its folder, the stack, and the notebook of its analysis.
    With none: the folders and stacks opened before. The library slides in over either. */
export function ExploreWorkspace() {
  const stackPath = useApp((st) => st.stackPath);
  // the folder the library opens on, or false while it is away
  const [library, setLibrary] = useState<string | null | false>(false);
  const close = useCallback(() => setLibrary(false), []);
  const browse = useCallback(() => setLibrary(stackPath ? dirname(stackPath) : null), [stackPath]);
  useModKey("o", browse);
  const comparing = useApp((st) => st.compare.length > 1);
  const sheet = library !== false && <LibrarySheet start={library} onClose={close} />;

  // The sheet keeps its place in both layouts, so opening a stack from it is seen (and puts it away).
  return (
    <div className={stackPath ? s.workspace : s.recent}>
      {sheet}
      {stackPath ? (
        <>
          <aside className={s.rail} aria-label="Stacks" data-single-keys>
            <StackRail onLibrary={browse} />
          </aside>
          <section className={s.center} aria-label="Viewer" data-single-keys>
            {comparing ? <CompareView /> : <Viewer />}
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
