import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Job, Sweep } from "@/api/types";
import { Notice, Skeleton } from "@/components";
import { orderedSeries } from "@/features/commands/commandModel";
import { resultsHref } from "@/features/jobs/jobModel";
import { conditionSeries } from "@/lib/color";
import { axisTitle, metricInfo, metricValue } from "@/lib/metrics";
import { isAnalysisId } from "@/lib/analyses";
import { ProfileChart, type XAxis } from "../ProfileChart";
import type { ProfileSeries } from "../summaryModel";
import { bestScore, conditionsWithValue, nameOf, partialTrend, pText, progressText, readings, rhoText, scoreMeasures, scoringText, SWEEP_CAVEAT, unchangedBySetting, verdict } from "./sweepModel";
import { SCORES } from "../methodsModel";
import s from "./Sweep.module.css";

/** How often a sweep with runs still going is read again. */
const POLL_MS = 3000;

interface Props {
  /** The run on screen: the repeated run or one of its repeats. */
  path: string;
  /** The conditions in the run's order (their colours), and its control. */
  order: string[];
  control: string | null;
  jobs: readonly Job[];
}

/** Whether every run of the sweep, and every score asked of one, has ended: until then the sweep is read again. */
const finished = (sw: Sweep | undefined) => !!sw && sw.runs.every((r) => ![r.status, r.score].some((s) => s === "queued" || s === "running"));

/** A run repeated at other values of one setting: each main measure against the setting, and whether the conclusion holds. */
export function SweepView({ path, order, control, jobs }: Props) {
  // a dose or time series is read along its order (a base gel first), so its trend is the series'
  const series = orderedSeries(order, control);
  const along = series ?? order;
  const q = useQuery({
    queryKey: ["sweep", path, along],
    queryFn: () => api.sweep(path, along),
    refetchInterval: (query) => (finished(query.state.data) ? false : POLL_MS),
  });
  if (q.isPending) return <Skeleton height={300} />;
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
  const jobOf = (p: string, id: string | null) => id ?? jobs.find((j) => j.output_dir === p)?.id ?? null;
  return (
    <div className={s.view}>
      <div className={s.lead}>
        <h2 className={s.leadTitle}>{sw.kind === "folder" ? `The same analysis on ${sw.runs.length} folders` : `${sw.runs.length} values of “${sw.label}”`}</h2>
        <ul className={s.values} aria-label="The runs of this sweep">
          {sw.runs.map((r) => {
            const id = jobOf(r.path, r.job);
            const text = `${nameOf(sw, r.value)}${unit}${r.parent ? " (the original run)" : ""}`;
            return (
              <li key={r.path}>
                {r.path === path ? <strong>{text}</strong> : <Link to={id ? resultsHref(id) : `/results?path=${encodeURIComponent(r.path)}`}>{text}</Link>}
              </li>
            );
          })}
        </ul>
        {progress && <p className={s.note}>{progress}</p>}
        <p className={s.note}>{SWEEP_CAVEAT}</p>
      </div>
      {scoreMeasures(sw).length > 0 && <ScoresSweep sweep={sw} parentValue={parentValue} />}
      {sw.measures.map((m) => (
        <MeasureSweep key={m} sweep={sw} measure={m} parentValue={parentValue} ordered={ordered} control={control} order={order} />
      ))}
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
}

/** One measure: its mean per condition against the setting, the verdict, and the values behind them. */
function MeasureSweep({ sweep, measure, parentValue, ordered, control, order }: MeasureProps) {
  const info = metricInfo(measure, isAnalysisId(sweep.tool) ? sweep.tool : null);
  const rs = readings(sweep, measure);
  const values = rs.map((r) => r.value);
  const colours = conditionSeries(sweep.conditions, control, order);
  const series: ProfileSeries[] = sweep.conditions.map((c, i) => {
    const means = sweep.means.filter((mn) => mn.measure === measure && mn.condition === c && mn.mean !== null);
    return { name: c, series: colours[i]!, n: Math.max(0, ...means.map((mn) => mn.n)), points: means.map((mn) => ({ depth: mn.value, mean: mn.mean!, sem: mn.sem })) };
  });
  const x = sweepAxis(sweep, values);
  const v = parentValue === null ? null : verdict(rs, parentValue, ordered);
  const id = `sweep-${measure}`;
  // a measure the setting cannot change: said in one line, never a chart of flat lines and a table of the same rows
  if (unchangedBySetting(sweep, measure))
    return (
      <section className={s.measure} aria-labelledby={id}>
        <h3 id={id} className={s.measureTitle}>
          {info.label}
        </h3>
        <p className={s.note}>Not changed by “{sweep.label}”: the same in every condition at all {values.length} values.</p>
      </section>
    );
  return (
    <section className={s.measure} aria-labelledby={id}>
      <h3 id={id} className={s.measureTitle}>
        {info.label}
      </h3>
      {v && (
        <p className={s.verdict} data-holds={v.holds}>
          {v.sentence}
        </p>
      )}
      {values.length > 1 ? <ProfileChart series={series} axis={axisTitle(info)} x={x} format={info.format === "percent" ? "percent" : "number"} /> : <p className={s.note}>The chart appears once a second value has finished.</p>}
      <ValuesTable sweep={sweep} measure={measure} values={values} info={info} ordered={ordered} />
    </section>
  );
}

/** A choice's tick: its name without the note in brackets ("Li", not "Li (fainter structures)"). */
const tickName = (name: string) => name.replace(/\s*\(.*\)$/, "");

/** The sweep's x axis: its setting against its values (a choice's or folder's name at each place). */
function sweepAxis(sweep: Sweep, values: number[]): XAxis {
  const setting = sweep.unit ? `${sweep.label} (${sweep.unit})` : sweep.label;
  const named = !!sweep.names?.length;
  return {
    title: setting,
    noun: sweep.label.toLowerCase(),
    read: (v) => `${sweep.label} ${nameOf(sweep, v)}${sweep.unit ? ` ${sweep.unit}` : ""}`,
    ticks: values,
    ...(named && { tickText: (v: number) => tickName(nameOf(sweep, v)) }),
    // places a half step in from each end, so a name centred on the first or last is not cut
    domain: values.length > 1 ? (named ? [values[0]! - 0.5, values[values.length - 1]! + 0.5] : [values[0]!, values[values.length - 1]!]) : undefined,
  };
}

/** How well each run's segmentation scored against its ground truth: the best value per score, a chart and the numbers. */
function ScoresSweep({ sweep, parentValue }: { sweep: Sweep; parentValue: number | null }) {
  const measures = scoreMeasures(sweep);
  const values = [...new Set((sweep.scores ?? []).map((sc) => sc.value))].sort((a, b) => a - b);
  const waiting = scoringText(sweep);
  const series: ProfileSeries[] = measures.map((m, i) => {
    const rows = (sweep.scores ?? []).filter((sc) => sc.measure === m && sc.mean !== null);
    return { name: scoreName(m), series: i, n: Math.max(0, ...rows.map((sc) => sc.n)), points: rows.map((sc) => ({ depth: sc.value, mean: sc.mean!, sem: null })) };
  });
  return (
    <section className={s.measure} aria-labelledby="sweep-scores">
      <h3 id="sweep-scores" className={s.measureTitle}>
        Scored against the ground truth
      </h3>
      {waiting && <p className={s.note}>{waiting}</p>}
      <ul className={s.best}>
        {measures.map((m) => {
          const best = bestScore(sweep, m, parentValue);
          return best ? (
            <li key={m}>
              <strong>{scoreName(m)}</strong> {best}
            </li>
          ) : null;
        })}
      </ul>
      {values.length > 1 ? <ProfileChart series={series} axis="Score (0 to 1)" x={sweepAxis(sweep, values)} /> : <p className={s.note}>The chart appears once a second value has been scored.</p>}
      <table className={s.table}>
        <caption className={s.caption}>Mean over all images, with its bootstrap 95% interval</caption>
        <thead>
          <tr>
            <th scope="col">{sweep.label}</th>
            {measures.map((m) => (
              <th key={m} scope="col" className={s.r}>
                {scoreName(m)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {values.map((value) => (
            <tr key={value}>
              <th scope="row">{nameOf(sweep, value)}</th>
              {measures.map((m) => {
                const sc = sweep.scores?.find((x) => x.value === value && x.measure === m);
                return (
                  <td key={m} className={s.r}>
                    {sc && sc.mean !== null ? `${sc.mean.toFixed(3)}${sc.ci_low !== null && sc.ci_high !== null ? ` (${sc.ci_low.toFixed(3)}–${sc.ci_high.toFixed(3)})` : ""}` : "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A score's name as the score run's own summary says it. */
const scoreName = (m: string) => SCORES.find((x) => x.column === m)?.label ?? m;


/** A value's trend in the table: ρ and its q, or why there is none to read ("— (2 of 4 conditions)", as the trend test says). */
function trendCell(sweep: Sweep, measure: string, value: number, t: Sweep["trends"][number] | undefined): string {
  if (partialTrend(sweep, measure, value)) return `— (${conditionsWithValue(sweep, measure, value).length} of ${sweep.conditions.length} conditions)`;
  return t && t.rho !== null ? `${rhoText(t.rho)}, ${pText(t.q ?? t.p).replace(/^p/, t.q == null ? "p" : "q")}` : "—";
}

/** Each value's mean per condition and, for an ordered series, its trend: the numbers the chart draws. */
function ValuesTable({ sweep, measure, values, info, ordered }: { sweep: Sweep; measure: string; values: number[]; info: ReturnType<typeof metricInfo>; ordered: boolean }) {
  const cell = (value: number, c: string) => {
    const mn = sweep.means.find((x) => x.measure === measure && x.value === value && x.condition === c);
    const beyond = mn?.censored ? `${mn.censored} beyond the depths sampled` : "";
    if (!mn || mn.mean === null) return beyond || "—";
    const { value: text, unit } = metricValue(info, mn.mean);
    const shown = unit === "%" ? `${text} %` : text;
    return beyond ? `${shown} (+ ${beyond})` : shown;
  };
  const trend = (value: number) => sweep.trends.find((t) => t.measure === measure && t.value === value);
  return (
    <table className={s.table}>
      <caption className={s.caption}>Mean per condition{ordered ? ", and Spearman’s ρ along the conditions’ order (its q corrected over the run’s measures)" : ""}</caption>
      <thead>
        <tr>
          <th scope="col">{sweep.label}</th>
          {sweep.conditions.map((c) => (
            <th key={c} scope="col" className={s.r}>
              {c}
            </th>
          ))}
          {ordered && (
            <th scope="col" className={s.r}>
              Trend ρ
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {values.map((value) => {
          const t = trend(value);
          return (
            <tr key={value}>
              <th scope="row">{nameOf(sweep, value)}</th>
              {sweep.conditions.map((c) => (
                <td key={c} className={s.r}>
                  {cell(value, c)}
                </td>
              ))}
              {ordered && <td className={s.r}>{trendCell(sweep, measure, value, t)}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
