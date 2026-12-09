import { useTable } from "@/api/hooks";
import type { AnalysisId, Run, Table } from "@/api/types";
import { Skeleton } from "@/components";
import { shellSeries, shellColumns } from "./objectsModel";
import { ObjectsView } from "./ObjectsView";
import { controlColor } from "./board/runFacts";
import { ProfileChart, type XAxis } from "./ProfileChart";
import { fileNamed, type SummarySpec } from "./summaryModel";
import s from "./SummaryTab.module.css";
import x from "./extras.module.css";

/** Every counted object's measures (diameter; shape and direction when the run measured them), per condition. */
export function ObjectsSection({ run, tool, spec, order, control }: { run: Run; tool: AnalysisId; spec: SummarySpec; order: string[]; control: string | null }) {
  const file = spec.objects ? fileNamed(run.files, spec.objects) : null;
  const table = useTable(file?.path ?? null);
  if (!file) return null;
  return (
    <section className={s.section} aria-labelledby="objects-title">
      <h2 id="objects-title" className={s.h2}>
        Objects
      </h2>
      {table.isPending ? (
        <Skeleton height={200} />
      ) : table.isError ? (
        <p>{table.error.message}</p>
      ) : (
        <ObjectsView table={table.data} tool={tool} group="condition" order={order} control={control} controlColor={controlColor(run.config)} threshold={null} words={{ things: "objects", thing: "Object" }} />
      )}
      {table.data?.truncated && <p className={x.note}>Only the first {table.data.rows.length} objects are counted.</p>}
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
export function RingsSection({ table, spec, order, control }: { table: Table; spec: SummarySpec; order: string[]; control: string | null }) {
  const rings = shellColumns(table.columns).map((c) => c.ring);
  const series = rings.length ? shellSeries(table, spec, order, control) : [];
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
