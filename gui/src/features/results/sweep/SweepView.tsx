import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Job, Sweep } from "@/api/types";
import { Button, Notice, Skeleton } from "@/components";
import { useDataAsk } from "@/features/commands/useDataAsk";
import { resultsHref } from "@/features/jobs/jobModel";
import { conditionColors, conditionSeries } from "@/lib/color";
import { axisTitle, labelWithUnit, metricInfo } from "@/lib/metrics";
import { isAnalysisId } from "@/lib/analyses";
import { DotChart, type DotRow } from "../DotChart";
import { ProfileChart, type LegendItem, type XAxis } from "../ProfileChart";
import type { ProfileSeries } from "../summaryModel";
import { ScoresSweep } from "./ScoresSweep";
import { SweepTable } from "./SweepTable";
import { valueText } from "../board/words";
import { fmtSig, sigFigureDecimals } from "@/lib/format";
import { commonVerdict, finishedText, inSentence, missingRuns, nameOf, progressText, readings, scoreMeasures, separateNote, sweepJobs, SWEEP_CAVEAT, unchangedBySetting, untestedText, unsharedNotes, verdict, waitingFor, spreadOf, sweepSpread, type Verdict } from "./sweepModel";
import { ICON_SM } from "@/components/icon";
import s from "./Sweep.module.css";
import { PLACEHOLDER } from "@/features/results/chartMargins";
import { orderedSeries } from "@/lib/series";

/** A chart of this many values or fewer is drawn no wider than `--sweep-chart-max-w`. */
const FEW_VALUES = 4;

/** How often a sweep whose exact trend counts are still being made is read again. */
const PENDING_POLL_MS = 3000;

interface Props {
  /** The run on screen: the repeated run or one of its repeats. */
  path: string;
  /** The conditions in the run's order (their colours), and its control. */
  order: string[];
  control: string | null;
  jobs: readonly Job[];
}

/** A run repeated at other values of one setting: each main measure against the setting, and whether the conclusion holds. */
export function SweepView({ path, order, control, jobs }: Props) {
  // a dose or time series is read along its order (a base gel first), so its trend is the series'
  const series = orderedSeries(order, control);
  const along = series ?? order;
  // read again once per change of its runs' jobs (a value started or finished), the last reading shown meanwhile, and
  // while an exact trend count is being made in the background, until it is (r13 corr M7)
  const q = useQuery({
    queryKey: ["sweep", path, along, sweepJobs(jobs, path)],
    queryFn: () => api.sweep(path, along),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.pending ? PENDING_POLL_MS : false),
  });
  if (q.isPending) return <Skeleton height={PLACEHOLDER.sweep} />;
  if (q.isError)
    return (
      <Notice tone="error" title="The sweep could not be read">
        {q.error.message}
      </Notice>
    );
  const sw = q.data;
  const unit = sw.unit ? ` ${sw.unit}` : "";
  const progress = progressText(sw);
  const parentValue = sw.runs.find((r) => r.parent)?.value ?? null;
  const ordered = series !== null;
  const apart = sw.separate ?? [];
  // one conclusion said by every measure is said once, over them (review r2 N8)
  const judged = sw.measures.filter((m) => !unchangedBySetting(sw, m));
  const common = commonVerdict(judged.map((m) => measureVerdict(sw, m, parentValue, ordered)));
  const one = (m: string) => <MeasureSweep key={m} sweep={sw} measure={m} parentValue={parentValue} ordered={ordered} control={control} order={order} said={!!common && judged.includes(m)} />;
  const jobOf = (p: string, id: string | null) => id ?? jobs.find((j) => j.output_dir === p)?.id ?? null;
  return (
    <div className={s.view}>
      <div className={s.lead}>
        <h2 className={s.leadTitle}>{sw.kind === "folder" ? `The same analysis on ${sw.runs.length} folders` : `${sw.runs.length} values of “${sw.label}”`}</h2>
        <RunList sweep={sw} path={path} unit={unit} jobOf={jobOf} />
        {progress && <p className={s.note}>{progress}</p>}
        <RunMissing sweep={sw} parentJob={jobOf(sw.parent, null)} />
        <p className={s.note}>{SWEEP_CAVEAT}</p>
        <UnsharedNotes sweep={sw} />
        {common && (
          <>
            <p className={s.detail}>The same for each of the {judged.length} measures below:</p>
            <VerdictBlock verdict={common} />
          </>
        )}
      </div>
      {scoreMeasures(sw).length > 0 && <ScoresSweep sweep={sw} parentValue={parentValue} />}
      {sw.measures.filter((m) => !apart.includes(m)).map(one)}
      {/* the run's secondary or switched-on measures, corrected in their own family: shown too, so a conclusion they reverse is seen (r14 walk-3 R14-1) */}
      {apart.length > 0 && (
        <>
          <h2 className={s.leadTitle}>Tested separately</h2>
          <p className={s.note}>{separateNote(sw)}</p>
          {apart.map(one)}
        </>
      )}
    </div>
  );
}

/** The runs of the sweep, a row each on hairlines: the one on screen in bold, the others links, and the run repeated tagged "original". */
function RunList({ sweep, path, unit, jobOf }: { sweep: Sweep; path: string; unit: string; jobOf: (path: string, id: string | null) => string | null }) {
  return (
    <ul className={s.values} aria-label="The runs of this sweep">
      {sweep.runs.map((r) => {
        const id = jobOf(r.path, r.job);
        const text = `${nameOf(sweep, r.value)}${unit}`;
        return (
          <li key={r.path}>
            {r.path === path ? <strong>{text}</strong> : <Link to={id ? resultsHref(id) : `/results?path=${encodeURIComponent(r.path)}`}>{text}</Link>}
            {r.parent && (
              <>
                {" "}
                <span className={s.origin}>original</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The measures some values did not make, said once per set of values that lack them (r41 NL-F). */
function UnsharedNotes({ sweep }: { sweep: Sweep & { unshared?: Record<string, number[]> } }) {
  const label = (m: string) => metricInfo(m, isAnalysisId(sweep.tool) ? sweep.tool : null).label;
  return unsharedNotes(sweep, label).map((text) => (
    <p key={text} className={s.note}>
      {text}
    </p>
  ));
}

/** "Run the missing values": the repeats that ended without results, started again at their own values (scored again when they were). */
function RunMissing({ sweep, parentJob }: { sweep: Sweep; parentJob: string | null }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { attempt, asking } = useDataAsk((e) => setError(e instanceof Error ? e.message : String(e)));
  const missing = missingRuns(sweep);
  if (!missing.length || !parentJob) return null;
  const again = async () => {
    setBusy(true);
    setError(null);
    await attempt(async (answer) => {
      await api.startSweep(parentJob, sweep.setting, missing.map((r) => r.setting_value!), missing.some((r) => r.score), undefined, answer);
      await queryClient.invalidateQueries({ queryKey: keys.jobs });
      await queryClient.invalidateQueries({ queryKey: ["sweep"] });
    });
    setBusy(false);
  };
  return (
    <div className={s.again}>
      <Button size="sm" variant="secondary" loading={busy} onClick={() => void again()}>
        Run the missing {missing.length === 1 ? "value" : `${missing.length} values`}
      </Button>
      {asking}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface MeasureProps {
  sweep: Sweep;
  measure: string;
  parentValue: number | null;
  ordered: boolean;
  control: string | null;
  order: string[];
  /** The verdict is said once above the measures, not under this one. */
  said?: boolean;
}

/** Why a measure has no chart: a second value still running, or none other that measured it (r43 SW-1). */
const chartWaitText = (rs: readonly { name: string }[], waiting: readonly string[]) =>
  waiting.length || !rs.length ? "The chart appears once a second value has finished." : `No chart: only ${rs[0]!.name} measured it.`;

/** A measure's verdict at the run's own value, null for a sweep that has none. */
function measureVerdict(sweep: Sweep, measure: string, parentValue: number | null, ordered: boolean): Verdict | null {
  if (parentValue === null) return null;
  const unmeasured = (sweep as Sweep & { unshared?: Record<string, number[]> }).unshared?.[measure]?.includes(parentValue);
  return verdict(readings(sweep, measure), parentValue, ordered, { waiting: waitingFor(sweep), untested: untestedText(sweep), conditions: sweep.conditions.length, unmeasured });
}

/** One measure: its mean per condition against the setting, the verdict, and the values behind them. */
function MeasureSweep({ sweep, measure, parentValue, ordered, control, order, said }: MeasureProps) {
  const info = metricInfo(measure, isAnalysisId(sweep.tool) ? sweep.tool : null);
  const rs = readings(sweep, measure);
  const values = rs.map((r) => r.value);
  const v = said ? null : measureVerdict(sweep, measure, parentValue, ordered);
  const id = `sweep-${measure}`;
  // a measure the setting cannot change: said in one line, never a chart of flat lines and a table of the same rows
  if (unchangedBySetting(sweep, measure))
    return (
      <section className={s.measure} aria-labelledby={id}>
        <h3 id={id} className={s.measureTitle}>
          {info.label}
        </h3>
        <p className={s.note}>Not changed by “{sweep.label}”: the same in every condition at {finishedText(values.length, waitingFor(sweep))}.</p>
      </section>
    );
  // the chart's SVG and PNG always shown, as on the trend charts (charts.module.css data-actions-shown)
  return (
    <section className={s.measure} aria-labelledby={id} data-actions-shown="">
      <h3 id={id} className={s.measureTitle}>
        {info.label}
      </h3>
      {v && <VerdictBlock verdict={v} />}
      {values.length > 1 ? (
        // a handful of values reads at a width of its own, not the pane's (review r2 N8)
        <div className={values.length <= FEW_VALUES ? s.chartFew : undefined}>
          <MeasureChart sweep={sweep} measure={measure} values={values} info={info} colours={conditionSeries(sweep.conditions, control, order)} hex={sweepColors(sweep.conditions, order, ordered, control)} />
        </div>
      ) : (
        <p className={s.note}>{chartWaitText(rs, waitingFor(sweep))}</p>
      )}
      <SweepTable sweep={sweep} measure={measure} values={values} info={info} ordered={ordered} />
    </section>
  );
}

/** A measure's verdict in parts: its one line (a small warn mark before it where a finished value breaks the conclusion, never
    the paragraph in the warn colour), the reason at each value it fails as a list, and what else there is to say, muted. */
function VerdictBlock({ verdict: v }: { verdict: Verdict }) {
  return (
    <div className={s.verdict} data-broken={v.broken}>
      <p className={s.verdictLine}>
        {v.broken && <TriangleAlert {...ICON_SM} className={s.warnMark} aria-hidden="true" />}
        {v.lead}
      </p>
      {v.because.length > 0 && (
        <ul className={s.because} aria-label="Where it fails, and why">
          {v.because.map((why) => (
            <li key={why}>{why}</li>
          ))}
        </ul>
      )}
      {v.notes.map((note) => (
        <p key={note} className={s.detail}>
          {note}
        </p>
      ))}
    </div>
  );
}

interface ChartProps {
  sweep: Sweep;
  measure: string;
  values: number[];
  info: ReturnType<typeof metricInfo>;
  colours: number[];
  /** Each condition's colour, as the board and Experiment draw it (`conditionColors`); "" where the palette is unread. */
  hex: string[];
}

/** Each of the sweep's conditions in its colour on the board: picked among every condition of the run, in its order. */
function sweepColors(conditions: readonly string[], order: readonly string[], ordered: boolean, control: string | null): string[] {
  const all = [...order, ...conditions.filter((c) => !order.includes(c))];
  const hex = conditionColors(all, ordered, control);
  return conditions.map((c) => hex[all.indexOf(c)] ?? "");
}

/** A number setting's values as a line per condition; a choice's or folder's, which have no order between them, as dots;
    each mean ± SD or ± SEM by the run's figures' rule (`sweepSpread`). */
function MeasureChart({ sweep, measure, values, info, colours, hex }: ChartProps) {
  const format = info.format === "percent" ? "percent" : "number";
  const kind = sweepSpread(sweep, measure);
  if (sweep.names?.length) {
    const rows = categoryRows(sweep, measure, values, info, colours, kind);
    return <DotChart rows={rows} axis={{ title: `${axisTitle(info)}, mean ± ${kind}`, format }} ariaLabel={`${info.label} at each ${inSentence(sweep.label)}. ${rows.map((r) => `${r.label}, ${r.sub}: ${r.note}`).join("; ")}`} />;
  }
  const series: ProfileSeries[] = sweep.conditions.map((c, i) => {
    const means = sweep.means.filter((mn) => mn.measure === measure && mn.condition === c && mn.mean !== null);
    return { name: c, series: colours[i]!, ...(hex[i] && { color: hex[i] }), n: Math.max(0, ...means.map((mn) => mn.n)), points: means.map((mn) => ({ depth: mn.value, mean: mn.mean!, sem: spreadOf(mn, kind), n: mn.n })) };
  });
  return <ProfileChart series={series} legend={legendOf(sweep, measure, series)} axis={axisTitle(info)} x={sweepAxis(sweep, values)} format={format} spread={kind} />;
}

/** Each value and condition as a dot with its spread (`kind`), grouped by value: the values a choice or folder sweep tried side by side. */
function categoryRows(sweep: Sweep, measure: string, values: readonly number[], info: ChartProps["info"], colours: readonly number[], kind: "SD" | "SEM"): DotRow[] {
  return values.flatMap((value) =>
    sweep.conditions.flatMap((c, i) => {
      const mn = sweep.means.find((x) => x.measure === measure && x.value === value && x.condition === c);
      if (!mn || mn.mean === null) return [];
      const sem = spreadOf(mn, kind);
      // its SEM (or SD) at the mean's decimals, without a share's unit, as the Means band writes them (r14 walk-3 R14-6)
      const k = info.format === "percent" ? 100 : 1;
      const spread = sem === null ? "" : ` ± ${fmtSig(sem * k, sigFigureDecimals(mn.mean * k))}`;
      return [{ key: `${value}-${c}`, label: nameOf(sweep, value), sub: c, series: colours[i], value: mn.mean, low: sem === null ? null : mn.mean - sem, high: sem === null ? null : mn.mean + sem, note: `${valueText(mn.mean, info)}${spread} (n = ${mn.n})` }];
    }),
  );
}

/**
 * The legend: each condition with its samples when every value has the same number; "n varies" (the table gives each)
 * when not; and the independent files when the runs counted a time-lapse's time points as samples.
 */
function legendOf(sweep: Sweep, measure: string, series: readonly ProfileSeries[]): LegendItem[] {
  return series.map((sr) => {
    const own = { series: sr.series, ...(sr.color && { color: sr.color }) };
    const files = sweep.untested ? sweep.files?.[sr.name] : undefined;
    if (files !== undefined) return { name: `${sr.name} (${files} ${files === 1 ? "file" : "files"})`, ...own };
    // a condition whose every value lies beyond the depths sampled has none to draw: said so, never "0 samples"
    const beyond = Math.max(0, ...sweep.means.filter((m) => m.measure === measure && m.condition === sr.name).map((m) => m.censored ?? 0));
    if (sr.n === 0 && beyond > 0) return { name: `${sr.name} (${beyond} beyond the depths sampled)`, ...own };
    const ns = new Set(sweep.means.filter((m) => m.measure === measure && m.condition === sr.name && m.mean !== null).map((m) => m.n));
    return ns.size > 1 ? { name: `${sr.name} (n varies, see the table)`, ...own } : { name: sr.name, ...own, n: sr.n };
  });
}

/** The sweep's x axis: its setting against its values. */
function sweepAxis(sweep: Sweep, values: number[]): XAxis {
  // the unit once, though the setting's own name says it ("Live threshold (%)")
  const setting = labelWithUnit(sweep.label, sweep.unit);
  return {
    title: setting,
    // the setting as it is named, in its own case: "against “Accept a fit from R²”"
    noun: `“${sweep.label}”`,
    read: (v) => `${sweep.label} ${nameOf(sweep, v)}${sweep.unit ? ` ${sweep.unit}` : ""}`,
    ticks: values,
    domain: values.length > 1 ? [values[0]!, values[values.length - 1]!] : undefined,
  };
}
