import clsx from "clsx";
import { useRef, useState } from "react";
import { FolderOpen, FolderSearch, X } from "lucide-react";
import { ICON, ICON_LG } from "@/components/icon";
import type { Job } from "@/api/types";
import { useAnalyses } from "@/api/hooks";
import { Badge, IconButton, PanelHeader, Skeleton, ProgressLine } from "@/components";
import { fmtWhen, isActive, progress, progressText, runStart, jobStatusLabel, jobStatusTone } from "@/features/jobs/jobModel";
import { groupRuns, runHeading, useJobNoun, useRunLabel } from "@/features/jobs/runLabel";
import { useKindLabel } from "@/lib/kindLabel";
import { basename, dirname } from "@/lib/format";
import { OpenRunFolder } from "./OpenRunFolder";
import { opensMenu } from "@/features/experiment/TileMenu";
import { RunRowMenu, runRowItems } from "./RunRowMenu";
import s from "./RunsRail.module.css";
import { OPEN_RESULTS_FOLDER } from "@/lib/copy";
import { APP_NAME } from "@/lib/appName";
import { PLACEHOLDER } from "./chartMargins";

interface Props {
  jobs: Job[];
  loading: boolean;
  failed: boolean;
  folders: string[];
  selectedJob: string | null;
  selectedPath: string | null;
  browsing: boolean;
  onBrowse: (open: boolean) => void;
  onSelect: (next: { job: string } | { path: string }) => void;
  onForget: (path: string) => void;
}

/** The list of runs: this session's jobs, newest first, then folders opened from disk. */
export function RunsRail({ jobs, loading, failed, folders, selectedJob, selectedPath, browsing, onBrowse, onSelect, onForget }: Props) {
  return (
    <>
      <PanelHeader
        title="Runs"
        actions={
          <IconButton
            size="sm"
            label={OPEN_RESULTS_FOLDER}
            active={browsing}
            icon={<FolderSearch {...ICON_LG} />}
            onClick={() => onBrowse(!browsing)}
          />
        }
      />
      {browsing && <OpenRunFolder onOpen={(path) => onSelect({ path })} onClose={() => onBrowse(false)} />}
      <div className={s.scroll}>
        <RunList jobs={jobs} loading={loading} failed={failed} selectedJob={selectedJob} onSelect={onSelect} />

        {folders.length > 0 && (
          <>
            <div className={s.sectionHead}>
              <h3 className={s.sectionTitle}>Opened folders</h3>
            </div>
            <ul className={s.list} aria-label="Opened results folders">
              {folders.map((path) => (
                <FolderItem key={path} path={path} selected={path === selectedPath} onSelect={onSelect} onForget={onForget} />
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}

type RunListProps = Pick<Props, "jobs" | "loading" | "failed" | "selectedJob" | "onSelect">;

/** This session's jobs, or the skeleton, error or empty state standing in for them. */
function RunList({ jobs, loading, failed, selectedJob, onSelect }: RunListProps) {
  const label = useRunLabel();
  if (loading) {
    return (
      <div className={s.skeletons}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={PLACEHOLDER.runRow} />
        ))}
      </div>
    );
  }
  if (failed && jobs.length === 0) {
    return <p className={s.note}>The list of runs could not be loaded. Check that {APP_NAME} is still running, then reload the page.</p>;
  }
  if (jobs.length === 0) {
    // said once, by the page beside the rail (with what to do), never in both places
    return null;
  }
  return (
    <ul className={s.list} aria-label="Analyses run here">
      {groupRuns(jobs).map(({ run, side }) => (
        <li key={run.id}>
          <JobItem job={run} selected={run.id === selectedJob} label={label} onSelect={onSelect} />
          {side.length > 0 && (
            <ul className={s.side} aria-label={`Side runs of ${label(run).title}`}>
              {side.map((j) => (
                <li key={j.id}>
                  <JobItem job={j} selected={j.id === selectedJob} label={label} onSelect={onSelect} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The most characters of a run's distinguishing end the rail keeps whole. */
const RAIL_TAIL = 18;
/** What a repeat's name puts before the setting it changed ("Copy run · Sensitivity 1.3"). */
const SEP = " · ";

/**
 * A run's name as the rail shows it: its distinguishing end, the part after its last " · " ("· Sensitivity 1.3") or a
 * window after its last comma (", 0–10 µm"), kept whole (`tail`), so runs of one name stay told apart (aes A11, walk-3 L9,
 * paper 13); the rest (`head`) cut by the column's own end ellipsis, so a row is cut once at most (r13 aes X2); whole
 * on hover. A repeat's suffix too long for that keeps its value, the text after its `setting`'s own name.
 */
export function railTitle(title: string, setting?: string): { head: string; tail: string } {
  const dot = title.lastIndexOf(SEP);
  const comma = title.lastIndexOf(", ");
  const at = dot >= 0 ? dot : comma >= 0 && /\d/.test(title.slice(comma)) ? comma : -1;
  if (at > 0 && title.length - at <= RAIL_TAIL) return { head: title.slice(0, at), tail: title.slice(at) };
  // a setting too long to keep whole keeps its whole value ("Copy run · Signal th… Li (fainter structures)"), never cut away (r15 Live/Dead L9)
  const value = setting && dot > 0 && title.startsWith(`${setting} `, dot + SEP.length) ? dot + SEP.length + setting.length : -1;
  return value > 0 ? { head: title.slice(0, value), tail: title.slice(value) } : { head: title, tail: "" };
}

function JobItem({ job, selected: on, label, onSelect }: { job: Job; selected: boolean; label: ReturnType<typeof useRunLabel>; onSelect: Props["onSelect"] }) {
  const p = progress(job);
  const { title, detail } = label(job);
  const noun = useJobNoun()(job);
  const analyses = useAnalyses().data;
  const setting = job.sweep ? analyses?.find((a) => a.id === job.kind)?.params.find((q) => q.name === job.sweep!.setting)?.label : undefined;
  const { head, tail } = railTitle(title, setting);
  const kindLabel = useKindLabel();
  const active = isActive(job.status);
  const meta = [detail, active ? progressText(job, noun) : null].filter(Boolean).join(" · ");
  const row = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const open = () => onSelect({ job: job.id });
  return (
    <>
      <button
        ref={row}
        type="button"
        className={clsx(s.run, on && s.on)}
        aria-current={on ? "true" : undefined}
        title={job.label}
        onClick={open}
        aria-keyshortcuts="Shift+F10"
        onContextMenu={(ev) => {
          // the run's actions at the row, as a Finder row's are
          ev.preventDefault();
          setMenu(true);
        }}
        onKeyDown={(ev) => {
          // the menu key or Shift+F10: every engine, not only those that turn them into a contextmenu (r10 a11y N6)
          if (!opensMenu(ev)) return;
          ev.preventDefault();
          setMenu(true);
        }}
      >
        <span className={s.row}>
          {/* its start cut at the column's end when long, its distinguishing end kept */}
          <span className={s.name}>
            <span className={s.head}>{head}</span>
            {tail && <span className={s.tail}>{tail}</span>}
          </span>
          {job.status !== "succeeded" && <Badge tone={jobStatusTone(job)}>{jobStatusLabel(job)}</Badge>}
          {/* on the title line, so two runs of one name are told apart even when the detail is cut */}
          {!active && <span className={s.when}>{fmtWhen(runStart(job))}</span>}
        </span>
        <span className={s.meta}>{meta}</span>
        {job.status === "running" && <ProgressLine fraction={p.fraction} className={s.bar} />}
      </button>
      {menu && <RunRowMenu anchor={row} label={title} items={runRowItems(job, runHeading(job, kindLabel(job.kind)), open)} onClose={() => setMenu(false)} />}
    </>
  );
}

function FolderItem({
  path,
  selected: on,
  onSelect,
  onForget,
}: {
  path: string;
  selected: boolean;
  onSelect: Props["onSelect"];
  onForget: Props["onForget"];
}) {
  return (
    <li className={s.folderItem}>
      <button
        type="button"
        className={clsx(s.run, s.folder, on && s.on)}
        aria-current={on ? "true" : undefined}
        onClick={() => onSelect({ path })}
        title={path}
      >
        <span className={s.row}>
          <FolderOpen {...ICON} className={s.folderIcon} aria-hidden="true" />
          <span className={s.name}>{basename(path)}</span>
        </span>
        <span className={s.meta}>{dirname(path)}</span>
      </button>
      <IconButton
        size="sm"
        className={s.forget}
        label={`Remove ${basename(path)} from this list`}
        icon={<X {...ICON} />}
        onClick={() => onForget(path)}
      />
    </li>
  );
}
