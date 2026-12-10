import { labelWithUnit } from "@/lib/metrics";
import { useState } from "react";
import type { AnalysisId, Table } from "@/api/types";
import { Disclosure, Field, Select } from "@/components";
import { fmtNumber } from "@/lib/format";
import { scatterGroups } from "./chartModel";
import { sizeGroups } from "./domainsModel";
import { ProfileChart } from "./ProfileChart";
import { ScatterChart } from "./ScatterChart";
import { SizeHistogram } from "./SizeHistogram";
import { StripPlot } from "./StripPlot";
import { columnSpec, stripGroups, type MetricSpec } from "./summaryModel";
import { MAX_CATEGORIES, MAX_GROUPS, chartKind, conditionsOf, defaultChoice, distinct, lineSeries, numericColumns, textColumns, type ChartChoice, type ChartKind } from "./tableChartModel";
import s from "./SummaryTab.module.css";
import x from "./extras.module.css";

/** Charts drawn at most at once (one per value column). */
const MAX_CHARTS = 12;

const KIND_WORDS: Record<ChartKind, string> = {
  histogram: "How the values spread: a histogram per group.",
  strip: "Every row a dot, per category; the bar is the category's mean.",
  scatter: "Every row a point, coloured and shaped by group.",
  line: "A line per group, joining the rows in order.",
};

const axisName = (m: MetricSpec) => ((m.format === "number" ? labelWithUnit(m.label, m.unit) : m.label));
/** A column in a menu: its dictionary name, and the column as the file names it. */
const optionText = (tool: AnalysisId | null, c: string) => {
  const label = columnSpec(tool, c).label;
  return label.toLowerCase().replace(/\W/g, "") === c.toLowerCase().replace(/\W/g, "") ? c : `${label} · ${c}`;
};

/** Any table as charts: pick what goes across, the values and the colouring; the kind of chart follows the data. */
/** `conditions`: the run's conditions, so a chart grouped by them colours each as everywhere else. */
export function TableChart({ table, tool, conditions }: { table: Table; tool: AnalysisId | null; conditions?: Conditions }) {
  const [choice, setChoice] = useState<ChartChoice>(() => defaultChoice(table));
  const numbers = numericColumns(table);
  if (numbers.length === 0) return <p className={x.note}>This table has no numbers to chart.</p>;
  const kind = chartKind(table, choice);
  return (
    <div className={s.section}>
      <ChartControls table={table} tool={tool} choice={choice} onChange={setChoice} />
      <p className={x.note}>{KIND_WORDS[kind]}</p>
      {choice.ys.length === 0 ? (
        <p className={x.note}>Choose at least one value to chart.</p>
      ) : (
        <div className={s.grid}>
          {choice.ys.slice(0, MAX_CHARTS).map((y) => (
            <OneChart key={`${kind}-${y}`} table={table} tool={tool} choice={choice} kind={kind} y={y} conditions={conditions} />
          ))}
        </div>
      )}
      {choice.ys.length > MAX_CHARTS && <p className={x.note}>The first {MAX_CHARTS} values are charted.</p>}
    </div>
  );
}

function ChartControls({ table, tool, choice, onChange }: { table: Table; tool: AnalysisId | null; choice: ChartChoice; onChange: (c: ChartChoice) => void }) {
  const numbers = numericColumns(table);
  const across = [...textColumns(table, MAX_CATEGORIES), ...numbers];
  const groups = textColumns(table, MAX_GROUPS).filter((c) => distinct(table, c).length >= 2);
  const toggle = (c: string, on: boolean) => onChange({ ...choice, ys: numbers.filter((n) => (n === c ? on : choice.ys.includes(n))) });
  return (
    <div className={x.controls}>
      <Field label="Across">
        <Select value={choice.x ?? ""} onChange={(e) => onChange({ ...choice, x: e.target.value || null })} aria-label="Across">
          <option value="">Nothing: how the values spread</option>
          {across.map((c) => (
            <option key={c} value={c}>
              {optionText(tool, c)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Colour by">
        <Select value={choice.group ?? ""} onChange={(e) => onChange({ ...choice, group: e.target.value || null })} aria-label="Colour by">
          <option value="">Nothing</option>
          {groups.map((c) => (
            <option key={c} value={c}>
              {optionText(tool, c)}
            </option>
          ))}
        </Select>
      </Field>
      <Disclosure summary={`Values to chart (${choice.ys.length} of ${numbers.length})`}>
        <fieldset className={`${x.pickerBody} ${x.pickerList}`}>
          <legend className="visually-hidden">Values to chart</legend>
          {numbers.map((c) => (
            <label key={c} className={x.pickerItem}>
              <input type="checkbox" checked={choice.ys.includes(c)} onChange={(e) => toggle(c, e.target.checked)} />
              <span>{optionText(tool, c)}</span>
            </label>
          ))}
        </fieldset>
      </Disclosure>
    </div>
  );
}

/** One value column as the chart the data calls for. */
type Conditions = Parameters<typeof conditionsOf>[2];

function OneChart({ table, tool, choice, kind, y, conditions }: { table: Table; tool: AnalysisId | null; choice: ChartChoice; kind: ChartKind; y: string; conditions?: Conditions }) {
  const m = columnSpec(tool, y);
  if (kind === "strip") {
    const label = textColumns(table, Infinity).find((c) => c !== choice.x) ?? "";
    const { order, control } = conditionsOf(table, choice.x, conditions);
    return <StripPlot metric={m} groups={stripGroups(table, { groupColumn: choice.x!, labelColumn: label }, y, order, control)} />;
  }
  const { order, control } = conditionsOf(table, choice.group, conditions);
  if (kind === "scatter") {
    const mx = columnSpec(tool, choice.x!);
    const groups = scatterGroups(table, { x: choice.x!, y, group: choice.group, label: null }, order, undefined, control);
    return <ScatterChart groups={groups} x={mx} y={m} title={`${m.label} against ${mx.label.toLowerCase()}`} things="rows" />;
  }
  if (kind === "line") {
    const mx = columnSpec(tool, choice.x!);
    const series = lineSeries(table, choice.x!, y, choice.group, order, control);
    const xAxis = { title: axisName(mx), noun: mx.label.toLowerCase(), read: (v: number) => `${mx.label} ${fmtNumber(v)}` };
    return (
      <div className={s.chartCard}>
        <h3 className={x.h3}>{m.label}</h3>
        <ProfileChart series={series} axis={axisName(m)} x={xAxis} format={m.format} legend={series.map((sr) => ({ name: sr.name, series: sr.series, dash: sr.dash }))} />
      </div>
    );
  }
  const groups = sizeGroups(table, order, { group: choice.group, value: y }, true, control);
  const words = { title: m.label, things: "rows", measure: m.label, empty: "No row has a value here." };
  return (
    <div className={s.chartCard}>
      <h3 className={x.h3}>{m.label}</h3>
      <SizeHistogram groups={groups} threshold={null} unit={m.format === "number" ? (m.unit ?? "") : ""} start={groups.every((g) => g.values.every((v) => v >= 0)) ? 0 : null} words={words} />
    </div>
  );
}
