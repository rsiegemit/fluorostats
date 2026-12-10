import { useAnalyses } from "@/api/hooks";
import type { AnalysisId, Table } from "@/api/types";
import { inProse, metricInfo } from "@/lib/metrics";
import { ChartFrame } from "./ChartFrame";
import { DotChart, type DotRow } from "./DotChart";
import { spreadCorrelations, type SpreadCorrelation } from "./spreadModel";
import st from "./SummaryTab.module.css";

/** The settings whose measures are compared: the spread (its first measure, the Gini) against each clustering statistic. */
const SPREAD = "object_homogeneity";
const CLUSTERING = "point_pattern";

const rhoText = (rho: number | null) => (rho === null ? "—" : rho.toFixed(3).replace(/^-/, "−"));

/** "The Gini rises with X most closely (ρ 0.913, n = 12)", or why there is no ρ. */
function verdict(found: SpreadCorrelation[], reference: string, tool: AnalysisId): string {
  const ref = metricInfo(reference, tool).label;
  const best = [...found].filter((c) => c.rho !== null).sort((a, b) => Math.abs(b.rho!) - Math.abs(a.rho!))[0];
  if (!best) return `No statistic varies with ${inProse(ref)} over enough samples (at least three with both) to give a ρ.`;
  return `${ref} ${best.rho! >= 0 ? "rises" : "falls"} most closely with ${inProse(metricInfo(best.column, tool).label)} (Spearman ρ ${rhoText(best.rho)}, n = ${best.n} samples).`;
}

/**
 * When a run measured both the objects' spread and their clustering: Spearman's ρ of the spread's Gini against
 * each clustering statistic over the samples, the comparison of spatial statistics in the methods paper.
 */
export function SpreadSection({ table, tool }: { table: Table; tool: AnalysisId }) {
  const optional = useAnalyses().data?.find((a) => a.id === tool)?.optional_metrics;
  const reference = optional?.[SPREAD]?.[0];
  if (!reference) return null;
  const found = spreadCorrelations(table, reference, optional?.[CLUSTERING] ?? []);
  if (found.length === 0) return null;
  const title = `Clustering statistics against ${inProse(metricInfo(reference, tool).label)}`;
  const rows: DotRow[] = found.map((c) => ({ key: c.column, label: metricInfo(c.column, tool).label, value: c.rho, note: c.rho === null ? "too few samples" : `ρ ${rhoText(c.rho)}, n = ${c.n}` }));
  return (
    <section className={st.section} aria-label="Spatial statistics compared">
      <h2 className={st.h2}>Do the spatial statistics agree?</h2>
      <p className={st.verdict}>{verdict(found, reference, tool)}</p>
      <ChartFrame title={title} help={`Spearman's ρ of each statistic against ${inProse(metricInfo(reference, tool).label)} over the samples with both: 1 or −1 is the same ranking of the samples, 0 none.`} data={{ columns: ["Statistic", "Spearman ρ", "Samples"], rows: found.map((c) => [metricInfo(c.column, tool).label, rhoText(c.rho), c.n]) }}>
        <DotChart rows={rows} axis={{ title: "Spearman ρ", format: "number", domain: [-1, 1] }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
      </ChartFrame>
    </section>
  );
}
