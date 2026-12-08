import { useState } from "react";
import { Tabs } from "@/components";
import { LibraryPanel } from "@/features/library/LibraryPanel";
import { Viewer } from "@/features/viewer/Viewer";
import { DisplayPanel } from "@/features/viewer/DisplayPanel";
import { AnalyzePanel } from "@/features/analyze/AnalyzePanel";
import s from "./ExploreWorkspace.module.css";

type InspectorTab = "analyze" | "display";

/** Library on the left, the stack in the middle, the inspector on the right. */
export function ExploreWorkspace() {
  const [tab, setTab] = useState<InspectorTab>("analyze");
  return (
    <div className={s.workspace}>
      <aside className={s.left} aria-label="Library">
        <LibraryPanel />
      </aside>
      <section className={s.center} aria-label="Viewer">
        <Viewer />
      </section>
      <aside className={s.right} aria-label="Inspector">
        <Tabs
          label="Inspector"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "analyze", label: "Analyze" },
            { value: "display", label: "Display" },
          ]}
        />
        {/* Both stay mounted so switching tabs keeps a finished preview instead of re-running it. */}
        <div className={s.inspector} role="tabpanel" hidden={tab !== "analyze"}>
          <AnalyzePanel />
        </div>
        <div className={s.inspector} role="tabpanel" hidden={tab !== "display"}>
          <DisplayPanel />
        </div>
      </aside>
    </div>
  );
}
