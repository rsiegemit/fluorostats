import { useState } from "react";
import { PLACEHOLDER } from "./chartMargins";
import { useTable } from "@/api/hooks";
import type { AnalysisId, Run } from "@/api/types";
import { Notice, Skeleton, Switch } from "@/components";
import { conditionSeries } from "@/lib/color";
import { largeThreshold, leftOut, partitionCompartments, partitionSeries, sizeGroups, type PartitionColumn, type SizeGroup } from "./domainsModel";
import { ObjectsView } from "./ObjectsView";
import { blankUse, controlColor } from "./board/runFacts";
import { ChartActions } from "./ChartFrame";
import { ProfileChart, profileDomains } from "./ProfileChart";
import { fileNamed, groupOrder, type SummarySpec } from "./summaryModel";
import s from "./SummaryTab.module.css";
import x from "./extras.module.css";

/** The structures the charts leave out, as how many of how many and why; a warning when they are most of them. */
function LeftOutNote({ groups }: { groups: readonly SizeGroup[] }) {
  const note = leftOut(groups, "structures");
  if (!note) return null;
  return note.most ? (
    <Notice tone="warn" title="Most structures are left out">
      {note.text}
    </Notice>
  ) : (
    <p className={s.lede}>{note.text}</p>
  );
}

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
      <LeftOutNote groups={groups} />
      {table.isPending ? (
        <Skeleton height={PLACEHOLDER.objects} />
      ) : table.isError ? (
        <p>{table.error.message}</p>
      ) : (
        <ObjectsView
          table={table.data}
          tool={tool}
          group="group"
          order={order}
          control={control}
          controlColor={controlColor(run.config)}
          threshold={largeThreshold(run.config)}
          words={{ things: "structures", thing: "Structure", diameterTitle: "Structure diameters" }}
        />
      )}
    </section>
  );
}

/** What the intensity is, by whether the run subtracted a blank from all, some or none of the conditions. */
const INTENSITY_WORDS = {
  all: "Mean blank-subtracted intensity",
  some: "Mean intensity (less the blank, in the conditions that have one)",
  none: "Mean intensity (no blank subtracted)",
} as const;

/** The compartments as a panel's end labels name them. */
const SHORT: Record<PartitionColumn, string> = { mean_domain: "inside", mean_matrix: "surrounding", mean_depleted: "darker" };

/** Mean intensity inside structures and in the surrounding material against depth: one panel per condition on one shared scale,
    the compartment as the line pattern; "darker than around it" on request. */
export function PartitionSection({ run, spec, order, control }: { run: Run; spec: SummarySpec; order: string[]; control: string | null }) {
  const file = spec.partition ? fileNamed(run.files, spec.partition) : null;
  const table = useTable(file?.path ?? null);
  const [depleted, setDepleted] = useState(false);
  if (!file) return null;
  // each panel is one condition, so its lines need only the compartment, in a word
  const label = (c: PartitionColumn) => SHORT[c];
  const hasDepleted = !!table.data && partitionCompartments(table.data).some((c) => c.column === "mean_depleted");
  const shown = (c: PartitionColumn) => (c === "mean_depleted" ? depleted : true);
  const kept = table.data ? partitionSeries(table.data, label, order, control, shown) : [];
  const groupCol = table.data?.columns.indexOf("group") ?? -1;
  const groups = groupOrder(
    (table.data?.rows ?? []).map((r) => String(r[groupCol] ?? "")),
    order,
  );
  const domains = kept.length ? profileDomains(kept) : undefined;
  return (
    <section className={s.section} aria-labelledby="partition-title" data-chart-set="">
      <div className={x.headRow}>
        <h2 id="partition-title" className={s.h2}>
          Inside structures and surrounding material, by depth
        </h2>
        {/* one SVG / PNG for the whole set of panels, each named by its condition */}
        <span className={x.headTools}>
          <ChartActions title="Inside structures and surrounding material, by depth" set />
          {hasDepleted && <Switch label="Darker than around it" showLabel checked={depleted} onChange={setDepleted} />}
        </span>
      </div>
      <p className={s.lede}>{INTENSITY_WORDS[blankUse(run.config)]} inside structures (solid) and in the material around them (dashed), shaded ± SEM.</p>
      {table.isPending ? (
        <Skeleton height={PLACEHOLDER.profiles} />
      ) : table.isError ? (
        <p>{table.error.message}</p>
      ) : (
        <div className={x.multiples}>
          {groups.map((g, i) => {
            const mine = kept.filter((sr) => sr.name.startsWith(`${g}, `)).map((sr) => ({ ...sr, name: sr.name.slice(g.length + 2) }));
            const legend = [{ name: g, series: conditionSeries(groups, control, order)[i]!, n: mine[0]?.n }];
            return mine.length > 0 && <ProfileChart key={g} series={mine} axis="Mean intensity" legend={legend} domains={domains} />;
          })}
        </div>
      )}
    </section>
  );
}
