import { StopRun } from "@/features/jobs/StopRun";
import { Fragment, useEffect, useRef, useState, type Dispatch, type KeyboardEvent, type ReactNode, type RefObject, type SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, CircleMinus, Download, TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { ICON_SM } from "@/components/icon";
import { ICON } from "@/components/icon";
import { api } from "@/api/client";
import { host } from "@/lib/host";
import { SaveLink } from "@/lib/host/SaveLink";
import { keys, useAnalyses, useJobs, useTable } from "@/api/hooks";
import { isAnalysisId, summarySpec } from "@/lib/analyses";
import { planar } from "@/lib/record";
import { channelTableWarning } from "@/lib/channels";
import { windowReachWarnings } from "@/lib/aucWindows";
import { fileNamed } from "./summaryModel";
import { firstSliceWarnings } from "./depthModel";
import type { Job, Run, Table } from "@/api/types";
import { Button, Tooltip, usePopoverDismissal } from "@/components";
import { durationText, fmtWhen, isActive, jobStatusLabel, resultsHref, runStart, upsertJob } from "@/features/jobs/jobModel";
import { useNow } from "@/features/jobs/useNow";
import { useKindLabel } from "@/lib/kindLabel";
import { isAnalysisKind, runGist } from "@/lib/runName";
import { sideRunKind } from "@/features/commands/commandModel";
import { runLabel } from "@/features/jobs/runLabel";
import { basename } from "@/lib/format";
import { SAVE_VERB } from "@/lib/download";
import { useCopy } from "@/lib/useCopy";
import { ariaKeys } from "@/lib/shortcuts";
import { useModKey } from "@/lib/useModKey";
import { land } from "@/lib/focusRescue";
import { filesPerCondition } from "./board/findings";
import { blankWarnings, channelFlagWarnings, conditionOrder, filesReadOf, leftOutOfRecord, stackPaths, stackWarnings } from "./board/runFacts";
import { dataNoteWarnings } from "@/lib/dataNotes";
import { fileLabel } from "./columnNames";
import { useFileLabels } from "./hooks";
import { useMenuFlag } from "@/lib/host/menuState";
import s from "./RunView.module.css";

/** Stop a job, keeping the jobs list current with the server's answer. */
function useCancelRun(job: Job | null) {
  const queryClient = useQueryClient();
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancel = async () => {
    if (!job) return;
    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await api.cancelJob(job.id);
      queryClient.setQueryData<Job[]>(keys.jobs, (old) => upsertJob(old, updated));
    } catch (e) {
      setCancelError(`Could not stop the run: ${e instanceof Error ? e.message : String(e)}. Try again.`);
    } finally {
      setCancelling(false);
    }
  };
  return { cancel, cancelling, cancelError };
}

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const counted = (n: number, noun: string) => `${NUMBER_WORDS[n] ?? n} ${noun}${n === 1 ? "" : "s"}`;

/** "15 stacks in four conditions", "four conditions", or null when the record names none. A folder run's
    conditions and stacks are its per-sample table's (`perSample`, its condition column `group`): the samples
    it measured, by the folders it read them from (a linked file is recorded at its target, in another folder).
    "three conditions, one with nothing measured" when the table holds no row of some of the record's conditions. */
/** Whether a run counted a time-lapse's time points as samples (its notes say so). */
const timePointsCounted = (config: Run["config"] | null) => Array.isArray(config?.notes) && config.notes.some((n) => (n as { code?: unknown } | null)?.code === "time_points_as_samples");

export function runSize(config: Run["config"] | null, perSample: Table | null = null, group: string | null = null, label: string | null = null, noun = "stack"): string | null {
  const gi = perSample && group ? perSample.columns.indexOf(group) : -1;
  // a table too long to read whole still says how many rows it has (`total`), but not every condition's name
  const whole = !!perSample && !perSample.truncated;
  const names = perSample && gi >= 0 ? perSample.rows.map((r) => String(r[gi] ?? "")) : [];
  const order = conditionOrder(config, whole ? names : []);
  const listed = stackPaths(config).size;
  const measured = perSample && gi >= 0 ? (perSample.total ?? (whole ? perSample.rows.length : 0)) : 0;
  // what was measured, and of how many listed when some could not be: never the list's count for the measured one;
  // with neither, the files a folder run's record lists
  const stacks = measured || listed || filesReadOf(config).length;
  const of = measured && listed > measured ? `${measured} of ${listed} ${noun}s measured, in ` : "";
  if (!order.length) return null;
  const seen = new Set(names);
  // only a table read whole can say a condition measured nothing
  const empty = names.length && whole ? order.filter((c) => !seen.has(c)).length : 0;
  // a time-lapse whose time points were counted as samples: its files, and the time points they hold (corr L7)
  const files = timePointsCounted(config) && whole && label && perSample.columns.includes(label) && group ? [...filesPerCondition(perSample, group, label).values()].reduce((a, n) => a + n, 0) : 0;
  const head = of || (files && stacks ? `${files} ${files === 1 ? "file" : "files"} (${stacks} time points) in ` : stacks ? `${stacks} ${noun}${stacks === 1 ? "" : "s"} in ` : "");
  return `${head}${counted(order.length, "condition")}${empty ? `, ${NUMBER_WORDS[empty] ?? empty} with nothing measured` : ""}`;
}

/** The run's per-sample table, when its analysis has one (its stacks' channels are checked from it), and its condition column. */
function usePerSample(run: Run | null, tool: string | null) {
  const catalog = useAnalyses();
  const spec = tool && isAnalysisId(tool) ? summarySpec(tool, catalog.data) : null;
  const file = spec && run ? fileNamed(run.files, spec.perSample) : null;
  const fitsWindows = !!catalog.data?.find((a) => a.id === tool)?.fits_windows;
  return { table: useTable(file?.path ?? null).data ?? null, group: spec?.groupColumn ?? null, label: spec?.labelColumn ?? null, fitsWindows };
}

/** A depth run's per-stack profiles (depth_profiles_long.csv), read only when it measured from the first slice. */
function useStackProfiles(run: Run | null, tool: string | null) {
  const catalog = useAnalyses();
  // an analysis whose stacks' surface is checked (a catalog flag), measured from the first slice
  const checked = !!tool && isAnalysisId(tool) && !!catalog.data?.find((a) => a.id === tool)?.surface_check;
  const firstSlice = checked && (run?.config?.resolved as { surface?: unknown } | undefined)?.surface === "first_slice";
  const spec = firstSlice && isAnalysisId(tool) ? summarySpec(tool, catalog.data) : null;
  const file = spec?.stackProfiles && run ? fileNamed(run.files, spec.stackProfiles) : null;
  return useTable(file?.path ?? null).data ?? null;
}

/** A side run (a trend, a plan) leads back to the run whose table it ran on. */
function ParentLink({ job }: { job: Job | null }) {
  const kindLabel = useKindLabel();
  const parent = useJobs().data?.find((j) => !!job?.parent && j.id === job.parent) ?? null;
  if (!parent) return null;
  return (
    <p className={s.status}>
      From <Link to={resultsHref(parent.id)}>{runLabel(parent, kindLabel(parent.kind)).title}</Link>
    </p>
  );
}

/**
 * An opened folder's name under its title, when the title its record gives is not that name: two opened runs of one
 * title are told apart (r10 walk-1 L9). Null when the title is the folder's name.
 */
export const folderFact = (title: string, path: string): string | null => (basename(path) && basename(path) !== title ? `Folder ${basename(path)}` : null);

/** The run block: its title and one line of facts (what ran, on what, when, how long); Stop while it runs. */
/** A run's title cut where it may break: after each underscore and before each dot, so "run.tif" never breaks mid-extension. */
export const titleParts = (title: string): string[] => title.split(/(?<=_)|(?=\.)/).filter(Boolean);

/** The title with a break opportunity (`<wbr>`) at each of those places. */
const BreakingTitle = ({ title }: { title: string }) =>
  titleParts(title).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));

/** One line that warns (or notes a choice); what it names behind a disclosure: a sentence, or a list one item a line,
    never a run-on paragraph of names (r13 walk-4 N7). */
function Note({ note: n }: { note: { summary: string; detail: string | readonly string[]; chosen?: boolean } }) {
  return (
    <details className={s.stackNote}>
      <summary>
        {n.chosen ? <CircleMinus {...ICON_SM} className={s.noteGlyph} aria-hidden="true" /> : <TriangleAlert {...ICON_SM} className={s.warnGlyph} aria-hidden="true" />}
        {/* one chevron, the app's own on every summary (base.css), never a second after the words (aes 28, walk-4 L13) */}
        {n.summary}
      </summary>
      {typeof n.detail === "string" ? (
        <p>{n.detail}</p>
      ) : (
        <ul className={s.stackList}>
          {n.detail.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

export function RunHeader({ job, path, run, tool }: { job: Job | null; path: string; run: Run | null; tool: string | null }) {
  const now = useNow();
  const kindLabel = useKindLabel();
  const { cancel, cancelling, cancelError } = useCancelRun(job);
  const resolvedTitle = (run?.config?.resolved as { title?: unknown } | undefined)?.title;
  // a side run (a plan, a comparison) is titled with what it ran on, in full; a run by its dataset
  const title = job ? (isAnalysisKind(job.kind) ? runLabel(job, kindLabel(job.kind)).title : job.label || kindLabel(job.kind)) : (typeof resolvedTitle === "string" && resolvedTitle) || basename(path);
  const kind = tool ? sideRunKind(tool, run?.config, kindLabel) : null;
  // a side run whose title already names its kind ("Compare groups: …", "Trend: …") gets no subtitle saying it again
  const gist = tool && isAnalysisKind(tool) ? runGist(title, tool, kindLabel(tool)) : kind && !title.startsWith(kind) && !title.startsWith(`${kind.split(" ")[0]}:`) ? kind : null;
  const when = job ? fmtWhen(runStart(job)) : null;
  const took = job && job.started !== null ? durationText(job, now) : null;
  // a run that wrote its tables for the files it could measure is incomplete, as its results say, not failed
  const status = job && job.status !== "succeeded" ? jobStatusLabel(job) : null;
  // one fact per line, so a narrow rail never leaves a separator dangling at a line end
  const timing = [when, took && (isActive(job?.status ?? "succeeded") ? `running for ${took}` : took)].filter(Boolean).join(", ");
  // the stacks a run measured on other channels than the rest are said here, never only in the log
  const perSample = usePerSample(run, tool);
  // a run of single 2D images counts its files as images, never stacks (r13 walk-4), as does one whose every file was a
  // single plane (r14 walk-3 R14-4)
  const noun = useAnalyses().data?.find((a) => a.id === tool)?.planes === "2d" || (!!run?.config && planar(run.config)) ? "image" : "stack";
  const facts = [job ? null : folderFact(title, path), gist, runSize(run?.config ?? null, perSample.table, perSample.group, perSample.label, noun), status, timing].filter((f): f is string => !!f);
  // a Live/Dead run names the stacks whose stains no channel name showed, and whether they were counted
  const unnamed = channelFlagWarnings(run?.config ?? null);
  const odd = perSample.table && !unnamed.length ? channelTableWarning(perSample.table) : null;
  // a depth run from the first slice of stacks that seem to start above the sample: said with its results, not only before the run
  const profiles = useStackProfiles(run, tool);
  const resolved = run?.config?.resolved as { surface?: unknown } | undefined;
  const notes = [...stackWarnings(job ?? leftOutOfRecord(run?.config ?? null), noun), ...unnamed, ...(odd ? [odd] : []), ...blankWarnings(run?.config ?? null, perSample.table, perSample.fitsWindows), ...firstSliceWarnings(resolved?.surface, profiles), ...(perSample.table ? windowReachWarnings(perSample.table) : []), ...dataNoteWarnings(run?.config ?? null)];
  const heading = useRef<HTMLHeadingElement>(null);
  // Arriving here (a run that finished, a run opened) leaves focus nowhere when the control
  // that sent us has gone: land on the run's title, never steal it from anything else.
  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (lost && heading.current) land(heading.current);
  }, [job?.status, path]);
  return (
    <header className={s.header} data-status={job?.status}>
      <h1 ref={heading} className={s.title}>
        <BreakingTitle title={title} />
      </h1>
      <ParentLink job={job} />
      <p className={s.status}>
        {facts.map((f) => (
          <span key={f} className={s.fact}>
            {f}
          </span>
        ))}
      </p>
      {notes.map((n) => (
        <Note key={n.summary} note={n} />
      ))}
      {job && isActive(job.status) && (
        <StopRun size="sm" loading={cancelling} onStop={() => void cancel()} className={s.cancel} />
      )}
      {cancelError && (
        <p className={s.cancelError} role="alert">
          {cancelError}
        </p>
      )}
    </header>
  );
}

/** The one name, in both menus that offer it, for saving a whole run (desktop X3): a sheet follows in the app, so its ellipsis. */
export const ZIP_LABEL = `${SAVE_VERB} everything as a .zip${host.desktop ? "…" : ""}`;

/** The .zip a run saves as: named after its folder, so a save that fails names it (desktop X1). */
export const zipName = (path: string) => `${basename(path)}.zip`;

/** The name one of a run's files saves as: the run's folder, then the file as the menu names it, then its own extension
    ("Gel run — Per stack.csv"), never the machine name (auc_per_stack.csv) out of its run (r13 desktop X3). */
export function exportName(runPath: string, label: string, file: string): string {
  const ext = /\.[^.]+$/.exec(file)?.[0] ?? "";
  // a label's slash or colon would start a folder, or be refused, in a file name
  return `${basename(runPath)} — ${label.replace(/[\\/:]/g, "-")}${ext}`;
}

/** The one export menu: the run's main tables and record to download, and its folder's path to copy. */
export function ExportMenu({ run, path, state }: { run: Run | null; path: string; state: [boolean, Dispatch<SetStateAction<boolean>>] }) {
  // held by the run's view, so a board that arrives while the menu is open does not shut it
  const [open, setOpen] = state;
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { copy, copied } = useCopy();
  const files = (run?.files ?? []).filter((f) => f.kind === "table" || f.kind === "record").slice(0, 8);
  const labels = useFileLabels(run?.tool ?? null);
  // the menu bar's Export Tables… (⌘E) opens this menu, so it is dimmed while there is none
  useMenuFlag("canExport", run !== null);
  useModKey("e", () => setOpen((o) => !o));
  // a chosen save or Show in Finder puts the menu away (the save goes on behind it)
  const close = () => setOpen(false);
  return (
    <span ref={anchor} className={s.exportWrap}>
      <Tooltip content={`${SAVE_VERB} the run's tables`} shortcut="exportRun">
        <Button variant="secondary" icon={<Download {...ICON} />} aria-haspopup="menu" aria-expanded={open} aria-keyshortcuts={ariaKeys("exportRun")} onClick={() => setOpen(!open)}>
          Export
        </Button>
      </Tooltip>
      {open && (
        <ExportPanel panel={panel} anchor={anchor} onClose={close}>
          {files.map((f) => (
            <SaveLink key={f.path} role="menuitem" className={s.menuItem} href={api.rawUrl(f.path, true)} filename={exportName(path, fileLabel(f.name, labels), f.name)} title={f.name} onClick={close}>
              {/* a Save sheet follows in the app, so its ellipsis, as the .zip's item has */}
              {`${fileLabel(f.name, labels)}${host.desktop ? "…" : ""}`}
            </SaveLink>
          ))}
          <span role="separator" className={s.menuRule} />
          <SaveLink role="menuitem" className={s.menuItem} href={api.runZipUrl(path)} filename={zipName(path)} title="Every table, figure and the record, as one .zip named after the run" onClick={close}>
            {ZIP_LABEL}
          </SaveLink>
          {host.revealLabel ? (
            <button type="button" role="menuitem" className={s.menuItem} onClick={() => {
                close();
                void host.reveal(path);
              }}
            >
              {host.revealLabel}
            </button>
          ) : (
            <button type="button" role="menuitem" className={s.menuItem} onClick={() => void copy(path)}>
              {copied ? "Copied the folder's path" : "Copy the output folder's path"}
            </button>
          )}
        </ExportPanel>
      )}
    </span>
  );
}

function ExportPanel({ panel, anchor, onClose, children }: { panel: RefObject<HTMLDivElement>; anchor: RefObject<HTMLSpanElement>; onClose: () => void; children: ReactNode }) {
  usePopoverDismissal(panel, anchor, onClose);
  return (
    <div ref={panel} role="menu" aria-label="Export" tabIndex={-1} className={s.menu}>
      {children}
    </div>
  );
}

/** The other runs, folded under a quiet toggle at the top of the index. */
export function RunsToggle({ open: forced, children }: { open: boolean; children: ReactNode }) {
  const [chosen, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const open = chosen || forced;
  // Escape folds the list again, as it closes any other list that opened over the index
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // a run row's menu inside the list closes itself first: its Escape reaches here through the portal
    if (e.key !== "Escape" || !chosen || (e.target as HTMLElement).closest("[role=menu]")) return;
    e.stopPropagation();
    setOpen(false);
    toggle.current?.focus();
  };
  return (
    <div className={s.runs} onKeyDown={onKeyDown}>
      <button ref={toggle} type="button" className={s.runsToggle} aria-expanded={open} onClick={() => setOpen(!open)}>
        All runs
        <ChevronDown {...ICON} aria-hidden="true" className={open ? s.flip : undefined} />
      </button>
      {open && <div className={s.runsList}>{children}</div>}
    </div>
  );
}
