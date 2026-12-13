import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Calculator, FileStack, FileText, FlaskConical, FolderOpen, GitCompareArrows, Image, Keyboard, LayoutGrid, Microscope, Play, Repeat, Settings, Sheet, Table2, Target, TrendingUp } from "lucide-react";
import { OPEN_TABLE_ROUTE } from "@/features/commands/OpenTable";
import { openSettings } from "@/app/SettingsSheet";
import { pressShortcut } from "@/lib/host/appMenu";
import { ICON_LG } from "@/components/icon";
import { useAnalyses, useJobs, useMeta, useRun, useTable } from "@/api/hooks";
import { chartableMetrics, fileNamed } from "@/features/results/summaryModel";
import type { Analysis, Job } from "@/api/types";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { channelMismatch, pictureMismatch, sliceMismatch, STACK_FORMATS } from "@/features/analyze/requests";
import { measureCommands } from "./boardMeasures";
import { metricInfo } from "@/lib/metrics";
import { useApp } from "@/app/store";
import { Badge } from "@/components";
import { basename, dirname } from "@/lib/format";
import { isBlankName } from "@/features/library/libraryModel";
import { focusStageNext } from "@/lib/stageFocus";
import { fmtWhen, resultsHref, runStart, sortJobs, jobStatusLabel, jobStatusTone } from "./jobModel";
import { readRecent, withRecent, writeRecent, type PaletteItem } from "./paletteModel";
import { safeLocalStorage } from "@/lib/storage";
import { SHORTCUTS } from "@/lib/shortcuts";
import { datasetName } from "@/lib/runName";
import { defaultRun, isSideRun, topRuns, useRunLabel, type RunLabel } from "./runLabel";
import { useStacksUnder, useTreeStacks } from "./useTreeStacks";
import { OPEN_RESULTS_FOLDER } from "@/lib/copy";
import { TOOLS } from "@/features/results/board/tools";

export interface Command extends PaletteItem {
  icon: ReactNode;
  run: () => void;
  keys?: string[];
  badge?: ReactNode;
  /** Why it cannot be done here (an analysis of 2D images on a z-stack): listed, said, never run. */
  disabled?: string;
  /** Choosing it keeps the palette open (the "and N more" row). */
  keepOpen?: boolean;
}

const ICON = { ...ICON_LG, "aria-hidden": true } as const;

/** Workspace shortcuts: press G, then the letter (when not typing in a field). */
export const GO = [
  { key: "e", to: "/", title: SHORTCUTS.goExplore.label, icon: <Microscope {...ICON} />, keywords: "viewer stack library home" },
  { key: "x", to: "/experiment", title: SHORTCUTS.goExperiment.label, icon: <LayoutGrid {...ICON} />, keywords: "conditions batch groups" },
  { key: "r", to: "/results", title: SHORTCUTS.goResults.label, icon: <Table2 {...ICON} />, keywords: "runs tables figures outputs" },
];

export type Go = (to: string) => () => void;

/** The app commands the desktop menu bar and the top bar hold, found here by name in the browser too. */
const APP_COMMANDS: Command[] = [
  {
    id: "settings",
    group: "App",
    title: "Settings…",
    keywords: "settings preferences options workers threads cores memory folder runs where saved",
    icon: <Settings {...ICON} />,
    run: openSettings,
  },
  {
    id: "shortcuts",
    group: "App",
    title: "Keyboard shortcuts",
    keywords: "keys keyboard shortcuts hotkeys help",
    icon: <Keyboard {...ICON} />,
    run: () => pressShortcut("shortcuts"),
  },
];

/** The run Results shows (`job=` or `path=` in its address), as a query to carry on; null elsewhere or when Results shows the newest run. */
export function runOnScreen(pathname: string, search: string): string | null {
  if (pathname !== "/results") return null;
  const params = new URLSearchParams(search);
  const job = params.get("job");
  const path = params.get("path");
  return job ? `job=${encodeURIComponent(job)}` : path ? `path=${encodeURIComponent(path)}` : null;
}

/** A board's tools on the latest run (or the run on screen, `onScreen`; `here` when it is the one shown), open on its
    strongest measure (`?tool=`). */
const boardToolCommands = (go: Go, onScreen: string | null, here: boolean): Command[] => [
  {
    id: "compare",
    group: "Actions",
    title: `${TOOLS.compare.name}…`,
    detail: here ? "On this run's board, its strongest measure" : "On the latest run's board, its strongest measure",
    keywords: "compare conditions pairs groups test difference significant mann whitney cliff delta effect size",
    icon: <GitCompareArrows {...ICON} />,
    run: go(`/results?${onScreen ? `${onScreen}&` : ""}tool=compare`),
  },
  {
    id: "plan",
    group: "Actions",
    title: `${TOOLS.plan.name}…`,
    detail: here ? "On this run's board, its strongest measure" : "On the latest run's board, its strongest measure",
    keywords: "plan power sample size how many samples replicates n per group",
    icon: <Calculator {...ICON} />,
    run: go(`/results?${onScreen ? `${onScreen}&` : ""}tool=plan`),
  },
  {
    id: "make-figure",
    group: "Actions",
    title: `${TOOLS.figure.name}…`,
    detail: here ? "Of this run's strongest measure, for a paper" : "Of the latest run's strongest measure, for a paper",
    keywords: "make a figure plot graph chart publication journal panel",
    icon: <Image {...ICON} />,
    run: go(`/results?${onScreen ? `${onScreen}&` : ""}tool=figure`),
  },
];

/** What is done to the latest run from anywhere (or to the run on screen, `onScreen`): its figures, or the run again at other values. */
const latestRunCommands = (go: Go, onScreen: string | null = null, here = onScreen !== null): Command[] => [
  {
    id: "figures",
    group: "Actions",
    title: here ? "Figures of this run" : "Figures of the latest run",
    keywords: "figure figures fig plot graph chart make a figure export publication pdf png svg print journal",
    icon: <Image {...ICON} />,
    // the run's Figures tab (the one on screen, else the latest), where each figure is saved or made again
    run: go(`/results?${onScreen ? `${onScreen}&` : ""}tab=figures`),
  },
  ...boardToolCommands(go, onScreen, here),
  {
    id: "record",
    group: "Actions",
    title: here ? "Methods and record of this run" : "Methods and record of the latest run",
    keywords: "methods paragraph record settings version cite citation reproduce provenance",
    icon: <FileText {...ICON} />,
    run: go(`/results?${onScreen ? `${onScreen}&` : ""}tab=record`),
  },
  {
    id: "tables",
    group: "Actions",
    title: SHORTCUTS.exportRun.label,
    detail: here ? "On the Tables tab of this run" : "On the Tables tab of the latest run",
    keywords: "export save download csv tables data spreadsheet",
    icon: <Table2 {...ICON} />,
    run: go(`/results?${onScreen ? `${onScreen}&` : ""}tab=tables`),
  },
  {
    id: "sweep",
    group: "Actions",
    title: here ? "Repeat this run at other values…" : "Repeat the latest run at other values…",
    keywords: "sweep parameter range vary values setting sensitivity robustness repeat threshold method folders",
    icon: <Repeat {...ICON} />,
    // the run on screen (else the latest), its "Repeat at other values…" open
    run: go(`/results?${onScreen ? `${onScreen}&` : ""}sweep=1`),
  },
];

export const actionCommands = (go: Go, onScreen: string | null = null, here = onScreen !== null): Command[] => [
  {
    id: "run",
    group: "Actions",
    title: "Run an experiment",
    keywords: "batch analysis start new group stacks condition blanks",
    icon: <Play {...ICON} />,
    run: go("/experiment"),
  },
  {
    id: "open-folder",
    group: "Actions",
    title: `${OPEN_RESULTS_FOLDER}…`,
    keywords: "results output browse run_config tables figures record earlier",
    icon: <FolderOpen {...ICON} />,
    run: go("/results?browse=1"),
  },
  {
    id: "trend",
    group: "Actions",
    title: `${TOOLS.trend.name}…`,
    detail: here ? "On this run's board" : "On the latest run's board",
    keywords: "trend dose ordered order concentration series time course monotonic spearman jonckheere",
    icon: <TrendingUp {...ICON} />,
    // the board of the run on screen (else the latest), its trend set up on the measures it tested
    run: go(`/results?${onScreen ? `${onScreen}&` : ""}trend=1`),
  },
  {
    id: "open-table",
    group: "Actions",
    title: "Open a table…",
    keywords: "csv tsv table spreadsheet statistics compare groups agreement trend join stratified stouffer scheirer two factors factor ground truth",
    icon: <Sheet {...ICON} />,
    run: go(OPEN_TABLE_ROUTE),
  },
  {
    id: "score",
    group: "Actions",
    title: `${TOOLS.score.name}…`,
    detail: here ? "Of this run" : "Of the latest 2D or 3D run",
    keywords: "validate segmentation accuracy f1 dice precision recall average precision labels truth benchmark",
    icon: <Target {...ICON} />,
    // the scoring of the run on screen (it says so when that run cannot be scored); from elsewhere, of the latest run
    // that can be scored, which Results picks itself (the latest run overall may be one that cannot)
    run: go(`/results?${here && onScreen ? `${onScreen}&` : ""}score=1`),
  },
  ...latestRunCommands(go, onScreen, here),
  ...APP_COMMANDS,
  ...GO.map((g) => ({
    id: `go-${g.key}`,
    group: "Go to",
    title: g.title,
    keywords: g.keywords,
    icon: g.icon,
    keys: ["G", g.key.toUpperCase()],
    run: go(g.to),
  })),
];

/** The open stack's planes and channels, once its header is read. */
interface OpenStackShape {
  slices: number;
  channels: number;
  /** A single picture (PNG, JPEG): only an analysis of 2D images reads it. */
  picture?: boolean;
}

/** Why an analysis cannot measure the open stack, as the analysis picker says it ("Needs 2D images"); undefined when it can. */
function unfitFor(a: Analysis, open: OpenStackShape): string | undefined {
  if (sliceMismatch(a, "", open.slices)) return open.slices === 1 ? "Needs a z-stack: the open stack is one 2D image" : `Needs 2D images: the open stack has ${open.slices} slices`;
  if (pictureMismatch(a, "", open.picture)) return `Needs ${STACK_FORMATS}: the open file is a single picture`;
  if (channelMismatch(a, "", open.channels)) return "Needs two channels: the open stack has one";
  return undefined;
}

/** The words people type for a blank: an analysis that takes one, a stack named like one. */
const BLANK_WORDS = "blank blanks no dye background";

/** Words people type for what an analysis reports that its catalog names otherwise (λ, AUC, a censored fit), by
    what the catalog says it does, never by its id: its id itself is a word too. */
const synonyms = (a: Analysis): string =>
  [
    a.id,
    a.fits_windows ? "lambda λ penetration constant decay length auc area under the curve censored beyond the stack" : "",
    a.found_classes?.includes("live") && a.found_classes.includes("dead") ? "live dead viability cells survival" : "",
    a.planes === "2d" ? "2d image plane" : a.planes === "3d" ? "3d z-stack volume" : "",
    // its Blank setting found by the word (r15 walk-6 L23)
    a.uses_blank ? BLANK_WORDS : "",
  ].join(" ");

/**
 * Each analysis, found by its name, what it does, its settings and the measures it reports ("lambda",
 * "volume fraction", "smallest structure"): chosen, it opens on the open stack in Explore.
 */
export const analysisCommands = (analyses: readonly Analysis[], go: Go, open: OpenStackShape | null = null): Command[] =>
  analyses.map((a) => {
    const measures = [...a.tested_metrics, ...Object.values(a.optional_metrics ?? {}).flat()];
    const words = [a.summary, synonyms(a), ...a.params.map((p) => p.label), ...measures.map((m) => `${metricInfo(m, a.id).label} ${m.replace(/_/g, " ")}`)];
    return {
      id: `analysis:${a.id}`,
      group: "Analyses",
      title: a.title,
      detail: "In Explore, on the open stack",
      disabled: open ? unfitFor(a, open) : undefined,
      keywords: words.join(" "),
      icon: <Microscope {...ICON} />,
      run: () => {
        useAnalyze.getState().setAnalysis(a.id);
        go("/")();
      },
    };
  });

/** Stacks to open. Under a dataset's own group a row names only its condition (the group names the dataset),
    and only the group's first row carries the stack mark: never one glyph repeated down the list. */
export const stackCommands = (paths: string[], group: string, openStack: (path: string) => void, navigate: (to: string) => void, inDataset = false): Command[] =>
  paths.map((path, i) => ({
    id: `stack:${path}`,
    group,
    title: basename(path),
    detail: inDataset ? basename(dirname(path)) : `${datasetName(dirname(dirname(path)))} › ${basename(dirname(path))}`,
    icon: i === 0 ? <FileStack {...ICON} /> : null,
    // a stack named like a blank ("no fluoro") found by the word, as Experiment takes it (r15 walk-6 L23)
    ...(isBlankName(path) && { keywords: BLANK_WORDS }),
    run: () => {
      focusStageNext();
      openStack(path);
      navigate("/");
    },
  }));

const runCommands = (jobs: Job[], go: Go, label: (job: Job) => RunLabel): Command[] =>
  // a plan or other side run is reached from its run, never listed beside it
  sortJobs(topRuns(jobs))
    .slice(0, 12)
    .map((job) => ({
      id: `job:${job.id}`,
      group: "Recent runs",
      title: label(job).title,
      detail: [label(job).detail, fmtWhen(runStart(job))].filter(Boolean).join(" · "),
      keywords: `${jobStatusLabel(job)} ${job.kind}`,
      icon: <FlaskConical {...ICON} />,
      badge: job.status === "succeeded" ? null : <Badge tone={jobStatusTone(job)}>{jobStatusLabel(job)}</Badge>,
      run: go(resultsHref(job.id)),
    }));

/** Everything the palette can do: actions, workspaces, recent stacks and recent runs. */
export function useCommands(): Command[] {
  const navigate = useNavigate();
  const location = useLocation();
  const onScreen = runOnScreen(location.pathname, location.search);
  const recent = useRecentStacks();
  const openStack = useApp((st) => st.openStack);
  const { data: jobs } = useJobs();
  const { data: analyses } = useAnalyses();
  const label = useRunLabel();
  const tree = useTreeStacks();
  // the datasets of recent stacks and of the latest runs too (what Home lists), so a stack is
  // found by name from Home before its dataset is open again
  const runData = [...(jobs ?? [])]
    .filter((j) => !isSideRun(j) && !!j.source)
    .sort((a, b) => b.created - a.created)
    .map((j) => j.source!);
  const elsewhere = [...new Set([...recent.map((p) => dirname(dirname(p))), ...runData])].filter((d) => d !== tree.root);
  const second = useStacksUnder(elsewhere[0] ?? null);
  const third = useStacksUnder(elsewhere[1] ?? null);
  // the open stack's planes and channels: an analysis that cannot measure it is listed with why
  const stackPath = useApp((st) => st.stackPath);
  const meta = useMeta(stackPath).data;
  const shape = useMemo(() => (meta ? { slices: meta.shape[1], channels: meta.shape[0], picture: meta.picture } : null), [meta]);
  // the run a board's tools and measures open on: the one on screen, else the latest that finished (one still going
  // or failed has no board), named in the address so no step on the way drops what was asked
  const latest = defaultRun(sortJobs(jobs ?? []).filter((j) => j.status === "succeeded"));
  const onScreenJob = new URLSearchParams(onScreen ?? "").get("job");
  const target = onScreen ?? (latest ? `job=${encodeURIComponent(latest.id)}` : null);
  const targetJob = (jobs ?? []).find((j) => j.id === (onScreenJob ?? (onScreen ? null : latest?.id)));
  const measuresOf = targetJob?.status === "succeeded" ? (analyses ?? []).find((a) => a.id === targetJob.kind) : undefined;
  const measureRun = measuresOf && targetJob ? `job=${encodeURIComponent(targetJob.id)}` : null;
  // the board's measures, from the run's per-sample table, as its cards name them
  const runFiles = useRun(measureRun ? (targetJob?.output_dir ?? null) : null).data?.files ?? [];
  const boardTable = useTable(measuresOf ? (fileNamed(runFiles, measuresOf.outputs.per_sample ?? "")?.path ?? null) : null).data;
  const boardColumns = useMemo(() => (measuresOf && boardTable ? chartableMetrics(measuresOf.id, boardTable).map((m) => m.column) : []), [measuresOf, boardTable]);

  return useMemo<Command[]>(() => {
    const go: Go = (to) => () => navigate(to);
    return [
      ...actionCommands(go, target, onScreen !== null),
      ...analysisCommands(analyses ?? [], go, shape),
      ...measureCommands(measuresOf, measureRun, onScreen ? "Measures of this run" : "Measures of the latest run", go, boardColumns),
      ...stackCommands(recent, "Recent stacks", openStack, navigate),
      ...[tree, second, third].flatMap((t) =>
        // every condition's stacks a reader is installed for: never a file that would only fail to open
        t.root ? stackCommands(t.readable.filter((p) => !recent.includes(p)), `Stacks in ${datasetName(t.root)}`, openStack, navigate, true) : [],
      ),
      ...runCommands(jobs ?? [], go, label),
    ];
  }, [recent, tree, second, third, jobs, navigate, openStack, label, analyses, onScreen, target, shape, measuresOf, measureRun, boardColumns]);
}

/** Recent stacks, kept in localStorage and updated whenever a stack is opened. */
function useRecentStacks(): string[] {
  const stackPath = useApp((st) => st.stackPath);
  const [recent, setRecent] = useState<string[]>(() => readRecent(safeLocalStorage()));
  useEffect(() => {
    if (!stackPath) return;
    setRecent((list) => {
      const next = withRecent(list, stackPath);
      writeRecent(safeLocalStorage(), next);
      return next;
    });
  }, [stackPath]);
  return recent;
}
