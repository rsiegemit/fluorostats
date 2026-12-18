import { useState } from "react";
import { PLACEHOLDER } from "./chartMargins";
import { useTable } from "@/api/hooks";
import type { AnalysisId, Run } from "@/api/types";
import { Field, Select, Skeleton } from "@/components";
import { conditionColors } from "@/lib/color";
import { columnMetric, labelWithUnit } from "@/lib/metrics";
import { ChartFrame } from "./ChartFrame";
import { DotChart, KeyItem, type DotRow } from "./DotChart";
import { groupSummaries, meanNote, smallSampleSpread, type GroupSummary } from "./chartModel";
import { chartNumbers, meanText } from "./board/dotScales";
import { type ChosenColors, chosenColors } from "./board/runFacts";
import { boardColours } from "./board/useBoard";
import { samplesText, withUnitText } from "./board/words";
import { sigFigureDecimals, MISSING, stopped } from "@/lib/format";
import { columnSpec, fileNamed, type MetricSpec, type StripGroup, type SummarySpec } from "./summaryModel";
import s from "./SummaryTab.module.css";
import c from "./charts.module.css";

/** The section's name, which the depth profiles' view of the same means takes too. */
export const CONDITION_MEANS = "Condition means";

/** The files each condition's time points are of, when a time-lapse's time points were counted as samples; null otherwise. */
type TimeFiles = ReadonlyMap<string, number> | null;

/** A count of what each mean is of: samples, or the time points of a time-lapse counted as samples (r14 corr M-C). */
const ofText = (n: number, timeFiles: TimeFiles) => (timeFiles ? `${n} time point${n === 1 ? "" : "s"}` : samplesText(n));

/** The files every condition's time points are of, when they share one count ("2 files"); "" otherwise. */
function sharedFiles(timeFiles: TimeFiles): string {
  const counts = new Set(timeFiles?.values() ?? []);
  const [n] = [...counts];
  return counts.size === 1 && n !== undefined ? ` (${n} file${n === 1 ? "" : "s"})` : "";
}

/** What the chart draws, in a few words ("Mean ± SD", "Mean ± SD of 3 samples each" when every condition has as many, "of 10 time
    points (2 files) each" for a time-lapse counted by time point). */
export const spreadCaption = (spread: GroupSummary["spread"], median: boolean, each: number | null, timeFiles: TimeFiles = null) =>
  // one sample each has no spread and no median but itself: its value, said so (design r3 R3-5)
  each === 1 ? `The value of ${ofText(1, timeFiles)}${sharedFiles(timeFiles)} each` : `Mean ± ${spread}${median ? " and median" : ""}${each === null ? "" : ` of ${ofText(each, timeFiles)}${sharedFiles(timeFiles)} each`}`;

/** `spreadCaption`; how an SD worked back from the run's SEM was found is its tooltip (r10 aesthetic 18). */
function SpreadHelp({ spread, derived, median, each, timeFiles }: { spread: GroupSummary["spread"]; derived: boolean; median: boolean; each: number | null; timeFiles: TimeFiles }) {
  const text = spreadCaption(spread, median, each, timeFiles);
  return derived ? <span title="SD worked out as the run's SEM × √n">{text}</span> : <>{text}</>;
}

/** The sample count every condition shares, said once for the chart instead of on each row (r13 aes N11); null when they differ or one is unknown. */
function sharedCount(summary: GroupSummary): number | null {
  const [first] = summary.points;
  return first && first.n !== null && summary.points.every((p) => p.n === first.n) ? first.n : null;
}

/** The one notation of a summary's means and spreads (`chartNumbers`): each mean as the board writes it, and its spread
    (`of` its mean) at that mean's decimals, never more ("10.3 % ± 1.1", never "± 1.05": r14 walk-3 R14-6). */
function summaryNumbers(summary: GroupSummary, m: MetricSpec) {
  const numbers = chartNumbers(summary.points.map((p) => ({ mean: p.mean, points: [] }) as unknown as StripGroup), m.format);
  const k = (m.format === "percent" ? 100 : 1) / numbers.div;
  return (v: number, of: number | null = null) => {
    const decimals = numbers.decimals >= 0 || of === null ? numbers.decimals : sigFigureDecimals(of * k);
    return meanText({ mean: v, points: [] }, m.format, { ...numbers, decimals });
  };
}

/** A measure that cannot go below 0 (a share, a fold change): its mean − spread is cut there, never a negative share drawn (r10 injection N7). */
const FLOORED: readonly MetricSpec["format"][] = ["percent", "fold"];

/**
 * A condition's mean as a dot, ± its spread as a line (cut at 0 with a cap for a share), its median as a tick (when the
 * table has one), in `colour` (the board's colour of each condition: r13 aes X1). Every mean and spread in the one
 * notation and precision of the dots panels (`chartNumbers`: "6.8 % ± 1.1" beside "10.3 %", r13 aes N12); a spread without the unit, which follows its mean's.
 */
export function summaryRows(summary: GroupSummary, m: MetricSpec, colour: (name: string) => string | undefined = () => undefined, timeFiles: TimeFiles = null): DotRow[] {
  const inChart = summaryNumbers(summary, m);
  const each = sharedCount(summary);
  return summary.points.map((p) => {
    const low = p.mean !== null && p.spread !== null ? p.mean - p.spread : null;
    const clipped = low !== null && low < 0 && FLOORED.includes(m.format);
    const color = colour(p.group);
    return {
      key: p.group,
      label: p.group,
      series: p.series,
      ...(color && { color }),
      value: p.mean,
      low: clipped ? 0 : low,
      lowClipped: clipped,
      high: p.mean !== null && p.spread !== null ? p.mean + p.spread : null,
      median: p.median,
      note: meanNote(p.mean === null ? MISSING : withUnitText(inChart(p.mean), m), p.spread === null ? null : inChart(p.spread, p.mean), each !== null ? undefined : p.n === null ? "samples unknown" : ofText(p.n, timeFiles)),
    };
  });
}

/** Each condition's mean ± spread of one measure, from the run's own condition summary table, the measure picked from a menu. */
export function GroupSummarySection({ run, tool, spec, order, control, timeFiles = null }: { run: Run; tool: AnalysisId; spec: SummarySpec; order: string[]; control: string | null; timeFiles?: TimeFiles }) {
  const file = spec.groupSummary ? fileNamed(run.files, spec.groupSummary) : null;
  const table = useTable(file?.path ?? null);
  const [chosen, setChosen] = useState<string | null>(null);
  if (!file) return null;
  const all = table.data ? groupSummaries(table.data, order, control).filter((g) => !columnMetric(g.metric, tool).info.bookkeeping) : [];
  const summary = all.find((g) => g.metric === chosen) ?? all.find((g) => spec.metrics.some((m) => g.metric === m || g.metric.startsWith(`${m}_`))) ?? all[0];
  return (
    <section className={s.section} aria-labelledby="condition-means-title">
      <h2 id="condition-means-title" className={s.h2}>
        {CONDITION_MEANS}
      </h2>
      {table.isPending ? (
        <Skeleton height={PLACEHOLDER.means} />
      ) : table.isError ? (
        <p className={s.lede}>
          {file.name} could not be read: {stopped(table.error.message)}
        </p>
      ) : !summary ? (
        <p className={s.lede}>{file.name} holds no condition means.</p>
      ) : (
        <SummaryChart summary={summary} all={all} tool={tool} onChoose={setChosen} colour={boardColour(order, control, chosenColors(run.config))} timeFiles={timeFiles} />
      )}
    </section>
  );
}

/** Each condition's colour as the board draws it (`boardColours`: its ramp step in an ordered series, one colour past twelve, a colour the user chose), else none (its series token). */
export function boardColour(order: readonly string[], control: string | null, chosen: ChosenColors, pick: Parameters<typeof boardColours>[4] = conditionColors): (name: string) => string | undefined {
  const coloured = boardColours(order.map((name) => ({ name }) as StripGroup), order, control, chosen, pick);
  return (name) => coloured.find((g) => g.name === name)?.color || undefined;
}

function SummaryChart({ summary: written, all, tool, onChoose, colour, timeFiles }: { summary: GroupSummary; all: GroupSummary[]; tool: AnalysisId; onChoose: (m: string) => void; colour: (name: string) => string | undefined; timeFiles: TimeFiles }) {
  const summary = smallSampleSpread(written);
  const m = columnSpec(tool, summary.metric);
  // one sample each: its value, which has no spread and is its own median, so the chart and its key draw the value alone, as
  // its caption says (design r3 R3-5)
  const single = sharedCount(summary) === 1;
  const drawn = summaryRows(summary, m, colour, timeFiles);
  const rows = single ? drawn.map((r) => ({ ...r, low: null, high: null, lowClipped: false, median: null })) : drawn;
  const median = !single && summary.points.some((p) => p.median !== null);
  // the data table in the chart's numbers: a mean and its spread at one precision, the spread without a share's unit
  const inChart = summaryNumbers(summary, m);
  const shown = (v: number | null, of: number | null = null, unit = true) => (v === null ? MISSING : unit ? withUnitText(inChart(v, of), m) : inChart(v, of));
  const axis = (m.format === "number" ? labelWithUnit(m.label, m.unit) : m.label);
  const data = {
    columns: single ? ["Condition", "n", "Value"] : ["Condition", "n", "Mean", summary.spread, ...(median ? ["Median"] : [])],
    rows: summary.points.map((p) => (single ? [p.group, p.n ?? MISSING, shown(p.mean)] : [p.group, p.n ?? MISSING, shown(p.mean), shown(p.spread, p.mean, false), ...(median ? [shown(p.median)] : [])])),
  };
  return (
    <ChartFrame
      title={m.label}
      titleShown={false}
      help={<SpreadHelp spread={summary.spread} derived={summary !== written} median={median} each={sharedCount(summary)} timeFiles={timeFiles} />}
      data={data}
      controls={
        <Field label="Measure">
          <Select value={summary.metric} onChange={(e) => onChoose(e.target.value)} aria-label="Measure">
            {all.map((g) => (
              <option key={g.metric} value={g.metric}>
                {columnSpec(tool, g.metric).label}
              </option>
            ))}
          </Select>
        </Field>
      }
      legend={
        <ul className={c.keys} aria-label="Key">
          <KeyItem mark="filled">{single ? "value" : "mean"}</KeyItem>
          {!single && <KeyItem mark="interval">{`± ${summary.spread}`}</KeyItem>}
          {median && <KeyItem mark="median">median</KeyItem>}
        </ul>
      }
    >
      <DotChart rows={rows} axis={{ title: axis, format: m.format }} ariaLabel={`${m.label}, ${single ? "the value of each condition's one sample" : `mean ± ${summary.spread} per condition`}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
    </ChartFrame>
  );
}
