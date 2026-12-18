import { usePixelUnits } from "@/lib/usePixelUnits";
import { PLACEHOLDER } from "./chartMargins";
import { runUnits } from "@/lib/dataNotes";
import clsx from "clsx";
import { useEffect, useRef, useState, type Dispatch, type MouseEvent, type ReactNode, type SetStateAction } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { ICON } from "@/components/icon";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/api/client";
import { keys, useAnalyses, useJobs, useRun } from "@/api/hooks";
import type { AnalysisId, CommandId, Job, Run, RunFile } from "@/api/types";
import { Button, EmptyState, IconButton, Notice, NoticeActions, Skeleton, Tabs, tabPanelProps } from "@/components";
import { isActive } from "@/features/jobs/jobModel";
import { basename, dirname, stopped } from "@/lib/format";
import { useModKey } from "@/lib/useModKey";
import { isAnalysisId, methodsParagraph } from "@/lib/analyses";
import { isCommandId } from "@/features/commands/commandModel";
import { useDataAsk } from "@/features/commands/useDataAsk";
import { LivePanel, StoppedPanel } from "./JobPanels";
import { partialRun } from "@/features/experiment/runProgress";
import { runningHref } from "@/features/experiment/useSubmitRun";
import { OpenRunFolder } from "./OpenRunFolder";
import { FolderPicker } from "@/features/library/FolderPicker";
import { runErrorWords } from "@/features/experiment/runErrors";
import { MOVED_INPUT } from "@/lib/copy";
import { readsFrom } from "@/lib/missing";
import { SummaryTab } from "./SummaryTab";
import { TablesTab } from "./TablesTab";
import { FiguresTab } from "./FiguresTab";
import { groupFigures, sampleNames, unplottedNote } from "./figures";
import { strongestMeasures } from "./board/findings";
import { RecordTab } from "./RecordTab";
import { ScoreRun } from "./ScoreRun";
import { ScriptTables } from "./ScriptTables";
import { BlankNotices } from "./BlankNotices";
import { ChannelSetsNotice } from "./ChannelSetsNotice";
import { ExtraFieldsNotice, FailuresNotice } from "./FailuresNotice";
import { CommandSummary } from "./CommandSummary";
import { ExportMenu, RunHeader } from "./RunIndex";
import { RunSaveName, shownRunTitle } from "./runSaveName";
import { useKindLabel } from "@/lib/kindLabel";
import { ResultList } from "./board/ResultList";
import { conditionOrder, controlOf, parentRunOf } from "./board/runFacts";
import { SweepView } from "./sweep/SweepView";
import { RepeatButton } from "./sweep/RepeatButton";
import { useBoard, useBoardState, type BoardTables } from "./board/useBoard";
import { ChartTally, useChartTally } from "./chartTally";
import s from "./RunView.module.css";
import { APP_NAME } from "@/lib/appName";
import { RUN_RECORD } from "@/lib/analyses";
import { namesMissed } from "@/lib/record";

type Tab = "summary" | "tables" | "figures" | "record" | "sweep";
const TABS: Tab[] = ["summary", "tables", "figures", "record", "sweep"];

interface LayoutProps {
  /** The other runs, folded at the top of the index. */
  runs: ReactNode;
  header: ReactNode;
  /** The results list and the small-sample line, once a board is in. */
  list?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/** A run: its index on the left (title, what ran, the results, export), its board or progress on the right. */
function RunLayout({ runs, header, list, footer, children }: LayoutProps) {
  // Below 1280 px the index folds to its button and opens over the board; choosing a result folds it again.
  const [open, setOpen] = useState(false);
  const fold = (e: MouseEvent) => (e.target as Element).closest("[data-go]") && setOpen(false);
  // ⌘E opens the Export menu (ExportMenu), which lives in the index: unfold it too.
  useModKey("e", () => setOpen(true));
  return (
    <div className={s.view}>
      {/* a group, not a landmark: it sits inside the Run region (landmarks nest only at the top) */}
      <div className={clsx(s.index, open && s.indexOpen)} role="group" aria-label="Run index">
        <span className={s.indexToggle}>
          <IconButton
            size="sm"
            label={open ? "Hide the run index" : "Show the run index"}
            aria-expanded={open}
            icon={open ? <PanelLeftClose {...ICON} /> : <PanelLeftOpen {...ICON} />}
            onClick={() => setOpen(!open)}
          />
        </span>
        {runs}
        {header}
        <div className={s.indexBody} onClick={fold}>
          {list}
        </div>
        {footer && <div className={s.indexFoot}>{footer}</div>}
      </div>
      <div className={s.main}>{children}</div>
    </div>
  );
}

/** One run: live progress, the failure, or its results. */
export function RunView({ job, path, runs }: { job: Job | null; path: string; runs: ReactNode }) {
  // a run that measured all but some files wrote its tables: its results show, with the Incomplete notice (M2)
  const finished = !job || job.status === "succeeded" || partialRun(job) !== null;
  const run = useRun(finished ? path : null);
  const tool = (run.data?.tool ?? job?.kind ?? null) as string | null;
  const kindLabel = useKindLabel();
  // a run of files with no pixel size: every unit below says pixels, not the 1 µm placeholder, while its view shows; a
  // depth analysis of files with no z-step says slices for what runs along z
  const catalog = useAnalyses();
  usePixelUnits(!run.data ? false : runUnits(run.data.config, !!catalog.data?.find((a) => a.id === tool)?.fits_windows));
  // Viewing a run never changes the window's open dataset: the top bar names the run's own (`resultsDocumentName`),
  // and only an explicit open (Explore, the library, Fill from a folder) changes it (r14 walk-3 R13-8b).

  const header = <RunHeader job={job} path={path} run={run.data ?? null} tool={tool} />;
  const layout = (children: ReactNode) => (
    <RunLayout runs={runs} header={header}>
      {children}
    </RunLayout>
  );
  if (job && isActive(job.status)) return layout(<LivePanel job={job} />);
  if (job && !finished) return layout(<StoppedPanel job={job} />);
  if (run.isPending) return layout(<Loading />);
  if (run.isError) return layout(<RunError error={run.error} job={job} path={path} />);
  if (!run.data) return layout(null);
  // every save in its view is named after the run, as its header names it, never its folder (r14 desktop X18)
  return (
    <RunSaveName.Provider value={shownRunTitle(job, run.data, path, kindLabel)}>
      <Finished run={run.data} path={path} runs={runs} header={header} tool={isAnalysisId(tool) ? tool : null} command={isCommandId(tool) ? tool : null} />
    </RunSaveName.Provider>
  );
}

function Loading() {
  return (
    <div className={s.loading}>
      <Skeleton height={PLACEHOLDER.runTitle.h} width={PLACEHOLDER.runTitle.w} />
      <Skeleton height={PLACEHOLDER.run} />
    </div>
  );
}

function RunError({ error, job = null, path }: { error: Error; job?: Job | null; path: string }) {
  const gone = error instanceof ApiError && error.status === 404;
  return (
    <div className={s.pad}>
      {gone && job ? (
        <MovedRun job={job} />
      ) : gone ? (
        // a folder of tables a script wrote opens as its tables (r14 walk-1 M-l); any other is not a results folder
        <ScriptTables
          path={path}
          fallback={
            <Notice tone="error" title={`No ${APP_NAME} results here`}>
              This folder has no run record ({RUN_RECORD}) and no tables, so a {APP_NAME} run did not write it, or stopped first. Open the folder a run wrote its tables into.
            </Notice>
          }
        />
      ) : (
        <Notice tone="error" title="These results could not be read">
          {stopped(error.message)} If the folder was moved or deleted, open it again from its new place.
        </Notice>
      )}
    </div>
  );
}

/**
 * A run this app ran whose results folder is no longer where it wrote it: said so, never "not a run", with the two
 * ways back: find the folder where it is now (opened from there), or run the job again from its own settings (r12 walk-2 M2).
 */
export function MovedRun({ job }: { job: Job }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [finding, setFinding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the folder the run read, when it moved too: asked where it is now before anything starts (r13 walk-2 M1)
  const [moved, setMoved] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const { attempt, asking } = useDataAsk((e) => {
    if (e instanceof ApiError && e.reason === "inputs_moved" && e.folder) setMoved(e.folder);
    else setError(`The run did not start again: ${runErrorWords(e instanceof Error ? e.message : String(e))}`.replace(/([^.!?])$/, "$1."));
  });
  const again = async (inputDir?: string) => {
    setBusy(true);
    setError(null);
    await attempt(async (answer) => {
      const next = await api.rerunJob(job.id, [], {}, inputDir, answer);
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      navigate(runningHref(next.id));
    });
    setBusy(false);
  };
  return (
    <>
      <Notice tone="error" title="This run's results folder is gone or was moved">
        <p>
          {basename(job.output_dir)} is no longer in “{basename(dirname(job.output_dir))}”. Find it where it is now, or run it again with the same settings.
        </p>
        <NoticeActions>
          <Button size="sm" variant="secondary" onClick={() => setFinding(true)}>
            Find it…
          </Button>
          <Button size="sm" variant="secondary" loading={busy && !moved} onClick={() => void again()}>
            Run again
          </Button>
        </NoticeActions>
        {asking}
        {error && <p role="alert">{error}</p>}
      </Notice>
      {moved && (
        <Notice title={MOVED_INPUT}>
          <p>“{basename(moved)}” is no longer where the run read it. Choose where it is now to run it again.</p>
          <NoticeActions>
            <Button size="sm" variant="secondary" loading={busy} onClick={() => setPicking(true)}>
              Choose the folder…
            </Button>
          </NoticeActions>
        </Notice>
      )}
      {picking && moved && (
        <FolderPicker title="Where the stacks are now" start={dirname(moved)} mode={{ kind: "folder", onPick: (path: string) => (setPicking(false), void again(path)), summary: readsFrom }} onCancel={() => setPicking(false)} />
      )}
      {finding && <OpenRunFolder onOpen={(path) => navigate(`/results?path=${encodeURIComponent(path)}`)} onClose={() => setFinding(false)} />}
    </>
  );
}

/** The open results tab, kept in the URL as ?tab=. */
function useResultTab(): [Tab, (t: Tab) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab") as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) ? asked : "summary";
  // the chosen tab stays in view in its strip, which scrolls sideways at 400 % zoom (ood M8)
  useEffect(() => {
    document.querySelector(`[role="tablist"][aria-label="Result views"] [role="tab"][aria-selected="true"]`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab]);
  const setTab = (t: Tab) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set("tab", t);
        return next;
      },
      { replace: true },
    );
  return [tab, setTab];
}

interface FinishedProps {
  /** The Export menu's open state, kept while the board loads in beneath it. */
  exportMenu?: [boolean, Dispatch<SetStateAction<boolean>>];
  run: Run;
  path: string;
  runs: ReactNode;
  header: ReactNode;
  tool: AnalysisId | null;
  command: CommandId | null;
}

/** A finished run: its board when its tables are in, else its tables, figures and record. */
function Finished(own: FinishedProps) {
  const state = useBoard(own.run, own.tool);
  const exportMenu = useState(false);
  const props = { ...own, exportMenu };
  if (state.status === "ready") return <WithBoard {...props} tables={state.args} />;
  const summary =
    state.status === "loading" ? (
      <Loading />
    ) : state.status === "error" ? (
      <div className={s.pad}>
        <Notice tone="error" title={`${state.file} could not be read`}>
          {stopped(state.message)} Open it from the Tables tab or in a spreadsheet to check it.
        </Notice>
      </div>
    ) : props.command ? (
      <CommandSummary run={props.run} tool={props.command} />
    ) : (
      <NoSummary tool={props.tool} />
    );
  return <FinishedLayout {...props} summary={() => summary} />;
}

function WithBoard({ tables, ...props }: FinishedProps & { tables: BoardTables }) {
  const board = useBoardState(tables);
  return (
    <FinishedLayout
      {...props}
      list={(showSummary) => <ResultList board={board} onShow={showSummary} />}
      measures={strongestMeasures(board.shown, board.testsOf, (c) => board.omnibusOf(c)?.q ?? null).map((m) => m.column)}
      switchedOn={board.all.filter((m) => board.optedIn.has(m.column))}
      summary={() => <SummaryTab board={board} />}
    />
  );
}

function NoSummary({ tool }: { tool: AnalysisId | null }) {
  return (
    <p className={s.oneLine}>
      {tool ? "This run has no per-sample table to chart; its other tables and figures are in the tabs above." : `${APP_NAME} has no summary for this folder; its tables and figures are in the tabs above.`}
    </p>
  );
}

interface LayoutArgs extends FinishedProps {
  summary: () => ReactNode;
  list?: (showSummary: () => void) => ReactNode;
  /** The board's measures in its order, which orders the Figures tab's summary figures. */
  measures?: readonly string[];
  /** The measures switched on for the run (opt-in): the Figures tab names those it has no figure of. */
  switchedOn?: readonly { column: string; label: string }[];
}

/** The runs whose figures are the app's own charts of their tables (a score, a test or a trend): no image files of their own. */
const CHARTED: readonly CommandId[] = ["validate", "stats", "agreement"];

function FinishedLayout({ run, path, runs, header, tool, command, summary, list, measures, switchedOn = [], exportMenu }: LayoutArgs) {
  const own = useState(false);
  const [asked, setTab] = useResultTab();
  // a run repeated at other values of a setting, or one of its repeats: its Sweep tab
  const jobs = useJobs().data ?? [];
  const swept = jobs.some((j) => (j.output_dir === path && !!j.sweep) || j.sweep?.parent === path);
  const job = jobs.find((j) => j.output_dir === path);
  const tab = asked === "sweep" && !swept ? "summary" : asked;
  // each tab opens at its top: never at the scroll the previous tab was left at
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => void body.current?.scrollTo({ top: 0 }), [tab]); // void: an effect returns only a cleanup, and scrollTo may return a promise
  const tables = run.files.filter((f) => f.kind === "table");
  const figures = run.files.filter((f) => f.kind === "image" || f.kind === "pdf");
  // a figure counts once, written as a PNG, a PDF or both, as the Figures tab shows it
  const shown = groupFigures(figures).reduce((n, g) => n + g.figures.length, 0);
  // a score, test or trend: its figures are its charts, each saved as SVG or PNG, beside any figure file it wrote
  const charted = !!command && CHARTED.includes(command);
  // its charts, counted as its Summary or Figures tab draws them
  const tally = useChartTally(path);
  const analyses = useAnalyses().data;
  const footer = (
    <>
      <ExportMenu run={run} path={path} state={exportMenu ?? own} />
      {/* the Record is a tab, never a second button; Export and Repeat share the index's one row */}
      <RepeatButton job={job} run={run} footer />
    </>
  );
  return (
    <RunLayout runs={runs} header={header} list={list?.(() => setTab("summary"))} footer={footer}>
      {/* drawn here, not by the footer's button: the index (and its footer) folds away in a narrow window */}
      <RepeatButton job={job} run={run} autoOpen bare />
      <RunNotices run={run} />
      <ScoreRun run={run} path={path} />
      <FailuresNotice run={run} tool={tool} className={s.pad} />
      <ExtraFieldsNotice run={run} className={s.pad} />
      <BlankNotices run={run} analyses={analyses} leftOut={jobs.find((j) => j.output_dir === path)?.left_out} className={s.pad} />
      <Tabs
        label="Result views"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "summary", label: "Summary" },
          // a run that wrote no table (a table run's figure) has no Tables tab, never "Tables 0"
          ...(tables.length ? [{ value: "tables" as const, label: <TabLabel text="Tables" count={tables.length} /> }] : []),
          { value: "figures", label: <TabLabel text="Figures" count={charted ? (tally.count ?? 0) + shown || null : shown} /> },
          { value: "record", label: "Record" },
          ...(swept ? [{ value: "sweep" as const, label: "Sweep" }] : []),
        ]}
      />
      <div ref={body} className={s.tabBody} {...tabPanelProps("Result views", tab)}>
        {run.files.length === 0 ? (
          <EmptyState title="This folder is empty">The run wrote no files here; it may have stopped before writing them.</EmptyState>
        ) : (
          <>
            {tab === "summary" && (charted ? <ChartTally.Provider value={tally.say}>{summary()}</ChartTally.Provider> : summary())}
            {tab === "tables" && <TablesTab files={tables} tool={tool} run={parentRunOf(run)} measures={measures} />}
            {tab === "figures" && (charted ? <ChartTally.Provider value={tally.say}><ChartedFigures run={run} command={command} files={figures} /></ChartTally.Provider> : <FiguresTab files={figures} names={sampleNames(run.config)} order={{ measures, conditions: conditionOrder(run.config) }} note={unplottedNote(switchedOn, figures)} />)}
            {tab === "record" && <RecordTab run={run} />}
            {tab === "sweep" && <SweepView path={path} order={conditionOrder(run.config)} control={controlOf(run.config)} jobs={jobs} />}
          </>
        )}
      </div>
    </RunLayout>
  );
}

/** Warnings above the tabs: a cut-short file list, an unreadable record, a run that did not finish. */
function RunNotices({ run }: { run: Run }) {
  const warning = run.warning || null;
  const unfinished = run.config && run.config.status !== undefined && run.config.status !== "complete" && !namesMissed(run.config);
  const notes = [
    run.truncated === true && `This folder holds more files than ${APP_NAME} lists at once, so the first ${run.files.length} are shown.`,
    warning && `${warning}${run.config ? "" : " The settings that made these tables are unknown."}`,
    unfinished && `This run's record is marked “${String(run.config!.status)}”, so some outputs may be missing.`,
  ].filter((n): n is string => typeof n === "string");
  return (
    <>
      {notes.length > 0 && (
        <div className={s.pad}>
          {notes.map((n) => (
            <Notice key={n} tone="warn">
              {n}
            </Notice>
          ))}
        </div>
      )}
      <ChannelSetsNotice run={run} className={s.pad} />
    </>
  );
}

function TabLabel({ text, count }: { text: string; count: number | null }) {
  return (
    <span className={s.tabLabel}>
      {text}
      {count !== null && <span className={s.count}>{count}</span>}
    </span>
  );
}

/** The figures of a score, test or trend: the figure files it wrote, then its charts, drawn as on its Summary, each with SVG and PNG to save. */
function ChartedFigures({ run, command, files }: { run: Run; command: CommandId; files: RunFile[] }) {
  // the legend the figures go with: the run's Methods, as its record states it (`methodsCommands`); a test of a table
  // (Compare groups, a trend) shows its charts only, its Methods on its Summary and Record, never a third time (S12)
  const methods = methodsParagraph(run.config, useAnalyses().data);
  const legend = command === "stats" ? null : methods;
  return (
    <>
      <p className={s.oneLine}>{files.length ? "The figures this run wrote, then its charts of its tables." : "This run writes tables only; its figures are these charts of them."} Save each chart as SVG or PNG from its corner.</p>
      {legend && (
        <section className={s.pad} aria-label="Methods of these figures">
          <p className={s.legend}>{legend}</p>
        </section>
      )}
      {files.length > 0 && <FiguresTab files={files} names={sampleNames(run.config)} />}
      <CommandSummary run={run} tool={command} />
    </>
  );
}
