import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { ICON } from "@/components/icon";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAnalyses, useJobs, useRoots } from "@/api/hooks";
import { Button, IconButton, Notice, Skeleton } from "@/components";
import { isActive, resultsHref } from "@/features/jobs/jobModel";
import { LibraryPanel } from "@/features/library/LibraryPanel";
import { jumpToCondition } from "./ConditionSheet";
import { ExperimentSheet } from "./ExperimentSheet";
import { RunningNotebook } from "./RunningNotebook";
import { RunningView } from "./RunningView";
import { RunPanel } from "./RunPanel";
import { useRunPlans } from "./runPlan";
import { useExperiment } from "./useExperiment";
import { useRunningJob } from "./useRunningJob";
import s from "./ExperimentWorkspace.module.css";
import { APP_NAME } from "@/lib/appName";
import { PLACEHOLDER } from "@/features/results/chartMargins";
import { stopped } from "@/lib/format";

/** The run Experiment shows: the one named in the address (?job=), else the last run this page started while it runs. */
function useShownRun(): [string | null, () => void] {
  const [search, setSearch] = useSearchParams();
  const latest = useRunPlans((st) => st.latest);
  const dismiss = useRunPlans((st) => st.dismiss);
  const jobs = useJobs();
  const named = search.get("job");
  const latestActive = !!latest && !!jobs.data?.some((j) => j.id === latest && isActive(j.status));
  const back = () => {
    dismiss();
    if (named) setSearch({}, { replace: true });
  };
  return [named ?? (latestActive ? latest : null), back];
}

/** The Experiment workspace: conditions and their stacks beside the analysis, its settings
    and Run; while a run goes, its stacks' progress beside how far it is and Stop. */
export function ExperimentWorkspace() {
  const catalog = useAnalyses();
  const roots = useRoots();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const libraryFocus = useLibraryFocus(libraryOpen);
  const firstRoot = roots.data?.roots[0] ?? null;
  const ex = useExperiment(catalog.data, firstRoot);
  const [jobId, back] = useShownRun();

  if (jobId) return <Running key={jobId} jobId={jobId} onBack={back} />;
  return (
    <div className={clsx(s.workspace, libraryOpen && s.withLibrary)}>
      {libraryOpen && (
        <aside ref={libraryFocus.dock} className={s.library} aria-label="Library" onKeyDown={(e) => hidesLibrary(e) && setLibraryOpen(false)}>
          <LibraryPanel
            headAction={<IconButton size="sm" label="Hide the library (Esc)" icon={<PanelLeftClose {...ICON} />} onClick={() => setLibraryOpen(false)} />}
            startFolder={ex.effectiveInput}
          />
        </aside>
      )}
      <ExperimentSheet
        ex={ex}
        runsFolder={roots.data?.workdir ?? null}
        libraryToggle={
          !libraryOpen && (
            <Button variant="quiet" icon={<PanelLeftOpen {...ICON} />} title="Show the library, to drag stacks onto conditions" data-library-toggle="" onClick={() => setLibraryOpen(true)}>
              Library
            </Button>
          )
        }
      />
      <aside className={s.side} aria-label="Analysis and run">
        <CatalogGate catalog={catalog}>
          <RunPanel ex={ex} onJump={jumpToCondition} />
        </CatalogGate>
      </aside>
    </div>
  );
}

/** Whether this key, pressed inside the Library dock, puts it away, as it does the sheet Explore slides in: Escape, unless a
    filter is being cleared by it or a menu or dialog drawn from the dock takes it. */
const hidesLibrary = (e: KeyboardEvent<HTMLElement>) =>
  e.key === "Escape" && !e.defaultPrevented && !(e.target instanceof HTMLInputElement && e.target.value) && !(e.target instanceof Element && e.target.closest("[role='menu'], [role='dialog'], dialog"));

/** Focus follows the Library dock: opened, into its filter; closed, back to the button that opens it. */
function useLibraryFocus(open: boolean) {
  const dock = useRef<HTMLElement>(null);
  const seen = useRef(open);
  useEffect(() => {
    if (seen.current === open) return;
    seen.current = open;
    const to = open ? dock.current?.querySelector<HTMLElement>("input") : document.querySelector<HTMLElement>("[data-library-toggle]");
    to?.focus({ preventScroll: true });
  }, [open]);
  return { dock };
}

/** The Running screen of one job. */
function Running({ jobId, onBack }: { jobId: string; onBack: () => void }) {
  const run = useRunningJob(jobId);
  const navigate = useNavigate();
  const catalog = useAnalyses();
  const title = catalog.data?.find((a) => a.id === run.job?.kind)?.title ?? run.job?.label ?? "Run";
  return (
    <div className={s.workspace}>
      <RunningView run={run} onBack={onBack} onResults={() => navigate(resultsHref(jobId))} />
      <aside className={s.side} aria-label="Run progress">
        <RunningNotebook run={run} analysisTitle={title} />
      </aside>
    </div>
  );
}

/** The analyses' own loading and failure states, in place of what needs them. */
function CatalogGate({ catalog, children }: { catalog: ReturnType<typeof useAnalyses>; children: ReactNode }) {
  if (catalog.isError)
    return (
      <div className={s.loading}>
        <Notice tone="error" title="The analyses could not be loaded.">
          {stopped(catalog.error.message)} Check that {APP_NAME} is still running, then reload the page.
        </Notice>
      </div>
    );
  if (catalog.isPending)
    return (
      <div className={s.loading}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} width="80%" height={PLACEHOLDER.line} />
        ))}
      </div>
    );
  return <>{children}</>;
}
