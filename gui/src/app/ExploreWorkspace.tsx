import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { LibrarySheet } from "@/features/library/LibrarySheet";
import { RecentScreen } from "@/features/library/RecentScreen";
import { StackRail } from "@/features/library/StackRail";
import { CompareView } from "@/features/viewer/CompareView";
import { Viewer } from "@/features/viewer/Viewer";
import { AnalyzePanel } from "@/features/analyze/AnalyzePanel";
import { dirname } from "@/lib/format";
import { useModKey } from "@/lib/useModKey";
import { useOneSheet } from "@/components";
import { host } from "@/lib/host";
import { usePickers } from "@/lib/host/openPaths";
import { useApp } from "./store";
import s from "./ExploreWorkspace.module.css";

/** With a stack open: the rail of its folder, the stack, and the notebook of its analysis.
    With none: the folders and stacks opened before. The library slides in over either. */
export function ExploreWorkspace() {
  const stackPath = useApp((st) => st.stackPath);
  // the folder the library opens on, or false while it is away
  const [library, setLibrary] = useState<string | null | false>(false);
  const close = useCallback(() => setLibrary(false), []);
  useOneSheet(library !== false, close);
  const { pickFolder } = usePickers();
  // "Open a folder": the system's chooser in the desktop app, the library in a browser
  const browse = useCallback(() => (host.desktop ? void pickFolder() : setLibrary(stackPath ? dirname(stackPath) : null)), [stackPath, pickFolder]);
  const browseFrom = useCallback((path: string | null) => (path === null ? browse() : setLibrary(path)), [browse]);
  useModKey("o", browse);
  // a dataset opened from the menu, a dialog or a drop arrives as { library: folder }
  const location = useLocation();
  useEffect(() => {
    const state: unknown = location.state;
    if (state && typeof state === "object" && "library" in state) setLibrary((state as { library: string | null }).library);
  }, [location.key, location.state]);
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
          {/* tabIndex -1: not a tab stop of its own in Firefox; its controls are (a11y A12) */}
          <aside className={s.inspector} aria-label="Inspector" tabIndex={-1}>
            <AnalyzePanel />
          </aside>
        </>
      ) : (
        <RecentScreen onBrowse={browseFrom} />
      )}
    </div>
  );
}
