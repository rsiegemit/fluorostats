import { labelWithUnit } from "@/lib/metrics";
import { useState } from "react";
import type { Table } from "@/api/types";
import { Field, Select } from "@/components";
import { scatterGroups } from "./chartModel";
import { countedRows } from "./domainsModel";
import { RoseChart } from "./RoseChart";
import { ScatterChart } from "./ScatterChart";
import { StripPlot } from "./StripPlot";
import type { MetricSpec, StripGroup, SummarySpec } from "./summaryModel";
import x from "./extras.module.css";

/** One per-sample measure: a strip per condition, or a rose when the measure is an angle (so 179° sits beside 1°). */
export function SampleChart({ metric, groups }: { metric: MetricSpec; groups: StripGroup[] }) {
  if (!metric.circular) return <StripPlot metric={metric} groups={groups} />;
  return (
    <RoseChart
      groups={groups.map((g) => ({ name: g.name, series: g.series, values: g.points.filter((p) => !p.aux).map((p) => p.value) }))}
      period={metric.circular}
      title={metric.label}
      help={`${metric.help} Each wedge counts the samples in one 15° slice.`}
      things="samples"
    />
  );
}

const label = (m: MetricSpec) => ((m.format === "number" ? labelWithUnit(m.label, m.unit) : m.label));

/** Any two per-sample measures against each other, a point per sample, coloured and shaped by condition; extra fields left out. */
export function SampleScatter({ table, spec, metrics, order, control }: { table: Table; spec: SummarySpec; metrics: MetricSpec[]; order: string[]; control: string | null }) {
  const [pair, setPair] = useState<[string, string]>([metrics[0]?.column ?? "", metrics[1]?.column ?? ""]);
  if (metrics.length < 2) return null;
  const find = (c: string, fallback: number) => metrics.find((m) => m.column === c) ?? metrics[fallback]!;
  const [mx, my] = [find(pair[0], 0), find(pair[1], 1)];
  const menu = (value: string, onChange: (v: string) => void, name: string) => (
    <Field label={name}>
      <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${name}, per sample`}>
        {metrics.map((m) => (
          <option key={m.column} value={m.column}>
            {label(m)}
          </option>
        ))}
      </Select>
    </Field>
  );
  return (
    <ScatterChart
      groups={scatterGroups(countedRows(table), { x: mx.column, y: my.column, group: spec.groupColumn, label: spec.labelColumn }, order, undefined, control)}
      x={mx}
      y={my}
      title="Two measures per sample"
      help="Each point is one sample; its colour and shape give the condition. Extra fields are left out."
      controls={
        <div className={x.controls}>
          {menu(mx.column, (v) => setPair([v, my.column]), "Across")}
          {menu(my.column, (v) => setPair([mx.column, v]), "Up")}
        </div>
      }
    />
  );
}
