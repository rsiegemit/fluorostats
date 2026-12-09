import { useState } from "react";
import { useTable } from "@/api/hooks";
import type { AnalysisId, Run, Table } from "@/api/types";
import { Segmented, Skeleton } from "@/components";
import { metricInfo } from "@/lib/metrics";
import { objectGroups, objectMeasures, shellSeries, shellColumns, type ObjectMeasure } from "./objectsModel";
import { ProfileChart, type XAxis } from "./ProfileChart";
import { SizeHistogram } from "./SizeHistogram";
import { fileNamed, type SummarySpec } from "./summaryModel";
import s from "./SummaryTab.module.css";
import x from "./extras.module.css";

/** Every counted object's diameter (and elongation, when the run measured shape), per condition. */
export function ObjectsSection({ run, tool, spec, order }: { run: Run; tool: AnalysisId; spec: SummarySpec; order: string[] }) {
  const [chosen, setChosen] = useState<ObjectMeasure>("eq_diameter_um");
  const file = spec.objects ? fileNamed(run.files, spec.objects) : null;
  const table = useTable(file?.path ?? null);
  if (!file) return null;
  const measures = table.data ? objectMeasures(table.data) : [];
  const measure = measures.includes(chosen) ? chosen : "eq_diameter_um";
  const info = metricInfo(measure, tool);
  return (
    <section className={s.section} aria-labelledby="objects-title">
      <div className={s.sectionHead}>
        <h2 id="objects-title" className={s.h2}>
          Objects
        </h2>
        {measures.length > 1 && (
          <Segmented
            label="Object measure"
            size="sm"
            value={measure}
            onChange={setChosen}
            options={measures.map((m) => ({ value: m, label: metricInfo(m, tool).label }))}
          />
        )}
      </div>
      <p className={s.lede}>{info.help} Each bar counts the objects in one range, every object of every file of the condition.</p>
      <div className={s.chartCard}>
        {table.isPending ? (
          <Skeleton height={200} />
        ) : table.isError ? (
          <p>{table.error.message}</p>
        ) : (
          <SizeHistogram
            groups={objectGroups(table.data, measure, order)}
            threshold={null}
            unit={info.unit ?? ""}
            start={measure === "elongation" ? 1 : 0}
            words={{ title: `Object ${info.label.toLowerCase()}`, things: "objects", measure: info.label, empty: "No object was counted, so there is nothing to show." }}
          />
        )}
        {table.data?.truncated && <p className={x.note}>Only the first {table.data.rows.length} objects are counted.</p>}
      </div>
    </section>
  );
}

const RING_AXIS = (rings: number[]): XAxis => ({
  title: "Ring, from the centre (1) outwards",
  noun: "ring",
  read: (r) => `Ring ${r}`,
  ticks: rings,
});

/** The share of objects in each ring round the centre, per condition: one chart instead of a strip per ring. */
export function RingsSection({ table, spec, order }: { table: Table; spec: SummarySpec; order: string[] }) {
  const rings = shellColumns(table.columns).map((c) => c.ring);
  const series = rings.length ? shellSeries(table, spec, order) : [];
  if (!series.some((sr) => sr.points.length > 0)) return null;
  return (
    <section className={s.section} aria-labelledby="rings-title">
      <h2 id="rings-title" className={s.h2}>
        Where objects sit, inner to outer
      </h2>
      <p className={s.lede}>
        The field round the centre is cut into {rings.length} rings of equal width, out to the farthest object. Each line is a condition's mean
        share of objects per ring; shaded: ± one standard error over its files. Outer rings cover more area, so objects spread evenly
        give shares that rise ring by ring; shares that fall outwards mean the objects gather at the centre.
      </p>
      <div className={s.chartCard}>
        <ProfileChart series={series} axis="Share of objects" x={RING_AXIS(rings)} format="percent" />
      </div>
    </section>
  );
}
