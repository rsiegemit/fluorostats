import { type ReactNode, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useAnalyses, useRoots } from "@/api/hooks";
import { IconButton, Notice, Skeleton } from "@/components";
import { LibraryPanel } from "@/features/library/LibraryPanel";
import { jumpToCondition } from "./ConditionSheet";
import { ExperimentSheet } from "./ExperimentSheet";
import { RunPanel } from "./RunPanel";
import { type Experiment, useExperiment } from "./useExperiment";
import s from "./ExperimentWorkspace.module.css";

/** Below this window width the library dock starts collapsed, leaving room for the conditions. */
const WIDE_LIBRARY = "(min-width: 1200px)";

/** The library dock's open state: follows the window width until the user toggles it. */
function useWideLibrary(): [boolean, (open: boolean) => void] {
  const query = useMemo(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(WIDE_LIBRARY) : null), []);
  const [open, setOpen] = useState(() => query?.matches ?? true);
  useEffect(() => {
    if (!query) return;
    const follow = (e: MediaQueryListEvent) => setOpen(e.matches);
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [query]);
  return [open, setOpen];
}

/** The Experiment workspace: conditions and their stacks on the left, the analysis,
    its settings and Run on the right. */
export function ExperimentWorkspace() {
  const catalog = useAnalyses();
  const roots = useRoots();
  const [libraryOpen, setLibraryOpen] = useWideLibrary();
  const firstRoot = roots.data?.roots[0] ?? null;
  const ex = useExperiment(catalog.data, firstRoot);

  return (
    <div className={clsx(s.workspace, libraryOpen && s.withLibrary)}>
      <LibraryDock open={libraryOpen} onOpenChange={setLibraryOpen} startFolder={ex.effectiveInput} />
      <ExperimentSheet ex={ex} firstRoot={firstRoot} />
      <aside className={s.side} aria-label="Analysis and run">
        <CatalogGate catalog={catalog}>
          <RunColumn ex={ex} />
        </CatalogGate>
      </aside>
    </div>
  );
}

/** The library beside the conditions, so stacks can be dragged onto them; a rail when collapsed. */
function LibraryDock({ open, onOpenChange, startFolder }: { open: boolean; onOpenChange: (open: boolean) => void; startFolder: string | null }) {
  return open ? (
    <aside className={s.library} aria-label="Library">
      <LibraryPanel headAction={<IconButton size="sm" label="Hide the library" icon={<PanelLeftClose size={14} strokeWidth={1.75} />} onClick={() => onOpenChange(false)} />} startFolder={startFolder} />
    </aside>
  ) : (
    <div className={s.libraryRail}>
      <IconButton size="sm" label="Show the library to drag stacks onto conditions" icon={<PanelLeftOpen size={14} strokeWidth={1.75} />} onClick={() => onOpenChange(true)} />
    </div>
  );
}

/** The analyses' own loading and failure states, in place of what needs them. */
function CatalogGate({ catalog, children }: { catalog: ReturnType<typeof useAnalyses>; children: ReactNode }) {
  if (catalog.isError)
    return (
      <div className={s.inset}>
        <Notice tone="error" title="The analyses could not be loaded">
          {catalog.error.message}. Check that FluoroStats is still running, then reload the page.
        </Notice>
      </div>
    );
  if (catalog.isPending)
    return (
      <div className={s.loading}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} width="80%" height={14} />
        ))}
      </div>
    );
  return <>{children}</>;
}

/** The run column: the analysis, its settings, where results go and Run. */
function RunColumn({ ex }: { ex: Experiment }) {
  return (
    <RunPanel
      analyses={ex.analyses}
      analysis={ex.analysis}
      onAnalysis={(id) => {
        ex.setAnalysisId(id);
        ex.clearSubmitError();
      }}
      params={ex.manifestKind ? ex.params : ex.params.filter((p) => p.name !== "condition_from")}
      settings={ex.settings}
      onSetting={ex.setSetting}
      channels={ex.meta.data?.channels ?? []}
      outputBase={ex.outputBase}
      onOutputBase={ex.setOutputBase}
      outputPreview={ex.outputPreview}
      startFolder={ex.startFolder}
      readiness={ex.summary}
      checking={ex.checking}
      checklist={ex.checklist}
      blocked={ex.blocked}
      submitting={ex.submitting}
      submitError={ex.submitError}
      runLabel={ex.runLabel}
      onRun={() => void ex.run()}
      onJump={jumpToCondition}
    />
  );
}
