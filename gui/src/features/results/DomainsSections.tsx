import { useTable } from "@/api/hooks";
import type { AnalysisId, Run } from "@/api/types";
import { Skeleton } from "@/components";
import { conditionSeries } from "@/lib/color";
import { inProse, metricInfo } from "@/lib/metrics";
import { largeThreshold, partitionCompartments, partitionSeries, sizeGroups, type PartitionColumn, type SizeGroup } from "./domainsModel";
import { ObjectsView } from "./ObjectsView";
import { ProfileChart } from "./ProfileChart";
import { fileNamed, groupOrder, type SummarySpec } from "./summaryModel";
import s from "./SummaryTab.module.css";
import x from "./extras.module.css";

const excludedNote = (groups: readonly SizeGroup[]) => {
  const n = groups.reduce((a, g) => a + g.excluded, 0);
  return n ? ` ${n} structure${n === 1 ? "" : "s"} cut by the edge of a stack, or in an extra field, are left out, as in the medians.` : "";
};

/** Every structure's measures (diameter first, with the run's large-structure size marked), per condition. */
export function SizesSection({ run, tool, spec, order, control }: { run: Run; tool: AnalysisId; spec: SummarySpec; order: string[]; control: string | null }) {
  const file = spec.perObject ? fileNamed(run.files, spec.perObject) : null;
  const table = useTable(file?.path ?? null);
  if (!file) return null;
  const groups = table.data ? sizeGroups(table.data, order) : [];
  return (
    <section className={s.section} aria-labelledby="sizes-title">
      <h2 id="sizes-title" className={s.h2}>
        Structures
      </h2>
      {excludedNote(groups) && <p className={s.lede}>{excludedNote(groups).trim()}</p>}
      {table.isPending ? (
        <Skeleton height={200} />
      ) : table.isError ? (
        <p>{table.error.message}</p>
      ) : (
        <ObjectsView
          table={table.data}
          tool={tool}
          group="group"
          order={order}
          control={control}
          threshold={largeThreshold(run.config)}
          words={{ things: "structures", thing: "Structure", diameterTitle: "Structure diameters" }}
        />
      )}
      {table.data?.truncated && <p className={x.note}>Only the first {table.data.rows.length} structures are counted.</p>}
    </section>
  );
}

/** Mean intensity inside structures and in the surrounding gel against depth, per condition. */
export function PartitionSection({ run, spec, order, control }: { run: Run; spec: SummarySpec; order: string[]; control: string | null }) {
  const file = spec.partition ? fileNamed(run.files, spec.partition) : null;
  const table = useTable(file?.path ?? null);
  if (!file) return null;
  const label = (c: PartitionColumn) => metricInfo(c).label;
  const series = table.data ? partitionSeries(table.data, (c) => inProse(label(c)), order, control) : [];
  const groupCol = table.data?.columns.indexOf("group") ?? -1;
  const groups = groupOrder(
    (table.data?.rows ?? []).map((r) => String(r[groupCol] ?? "")),
    order,
  );
  // Colour names the condition, the line pattern the compartment (a neutral key).
  const legend = [
    ...groups.map((name, i) => ({ name, series: conditionSeries(groups, control)[i]! })),
    ...(table.data ? partitionCompartments(table.data) : []).map(({ column, dash }) => ({ name: label(column), series: -1, dash })),
  ];
  return (
    <section className={s.section} aria-labelledby="partition-title">
      <h2 id="partition-title" className={s.h2}>
        Inside structures and surrounding gel, by depth
      </h2>
      <p className={s.lede}>
        Mean blank-subtracted intensity at each depth below the surface, inside structures and in the gel around them; the line pattern
        tells them apart, the colour the condition. Shaded: ± one standard error over the condition's primary stacks.
      </p>
      <div className={s.chartCard}>
        {table.isPending ? (
          <Skeleton height={300} />
        ) : table.isError ? (
          <p>{table.error.message}</p>
        ) : (
          <ProfileChart series={series} axis="Mean intensity (blank subtracted)" legend={legend} />
        )}
      </div>
    </section>
  );
}
