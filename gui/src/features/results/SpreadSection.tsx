import { useAnalyses } from "@/api/hooks";
import type { AnalysisId, Table } from "@/api/types";
import { inProse, metricInfo } from "@/lib/metrics";
import { ChartFrame } from "./ChartFrame";
import { DotChart, type DotRow } from "./DotChart";
import { ScatterChart } from "./ScatterChart";
import { scatterGroups } from "./chartModel";
import { countedRows } from "./domainsModel";
import { columnSpec, type SummarySpec } from "./summaryModel";
import { CONSENSUS, alignedRho, separations, spearman, spreadCorrelations, withConsensus, type SpreadCorrelation } from "./spreadModel";
import { asFinite } from "@/lib/format";
import st from "./SummaryTab.module.css";

/** The settings whose measures are compared: the spread (its first measure, the Gini) against each clustering statistic. */
const SPREAD = "object_homogeneity";
const CLUSTERING = "point_pattern";

const rhoText = (rho: number | null) => (rho === null ? "—" : rho.toFixed(3).replace(/^-/, "−"));

/** "ρ −0.913 (aligned +0.913)": the signed ρ, and beside it the ρ turned so that agreeing with clustering is positive, when the two differ. */
export function rhoNote(column: string, rho: number | null, n: number): string {
  const aligned = alignedRho(column, rho);
  const turned = aligned !== null && aligned !== rho ? ` (aligned ${aligned > 0 ? "+" : ""}${rhoText(aligned)})` : "";
  return `ρ ${rhoText(rho)}${turned}, n = ${n}`;
}

/** "The Gini rises with X most closely (ρ 0.913, n = 12)", or why there is no ρ. */
function verdict(found: SpreadCorrelation[], reference: string, tool: AnalysisId): string {
  const ref = metricInfo(reference, tool).label;
  const best = [...found].filter((c) => c.rho !== null).sort((a, b) => Math.abs(b.rho!) - Math.abs(a.rho!))[0];
  if (!best) return `No statistic varies with ${inProse(ref)} over enough samples (at least three with both) to give a ρ.`;
  return `${ref} ${best.rho! >= 0 ? "rises" : "falls"} most closely with ${inProse(metricInfo(best.column, tool).label)} (Spearman ρ ${rhoText(best.rho)}, n = ${best.n} samples).`;
}

interface Props {
  table: Table;
  tool: AnalysisId;
  spec: Pick<SummarySpec, "groupColumn" | "labelColumn">;
  order: string[];
  control: string | null;
}

/**
 * When a run measured both the objects' spread and their clustering: Spearman's ρ of the spread's Gini against each
 * clustering statistic, the Gini against their consensus (each sample's mean z-score over them), and for two
 * conditions how well each tells them apart (AUC): the comparison of spatial statistics in the methods paper.
 */
export function SpreadSection({ table, tool, spec, order, control }: Props) {
  const optional = useAnalyses().data?.find((a) => a.id === tool)?.optional_metrics;
  const reference = optional?.[SPREAD]?.[0];
  if (!reference) return null;
  const others = optional?.[CLUSTERING] ?? [];
  const found = spreadCorrelations(table, reference, others);
  if (found.length === 0) return null;
  const title = `Clustering statistics against ${inProse(metricInfo(reference, tool).label)}`;
  const rows: DotRow[] = found.map((c) => ({ key: c.column, label: metricInfo(c.column, tool).label, value: c.rho, note: c.rho === null ? "too few samples" : rhoNote(c.column, c.rho, c.n) }));
  return (
    <section className={st.section} aria-label="Spatial statistics compared">
      <h2 className={st.h2}>Do the spatial statistics agree?</h2>
      <p className={st.verdict}>{verdict(found, reference, tool)}</p>
      <ChartFrame title={title} help={`Spearman's ρ of each statistic against ${inProse(metricInfo(reference, tool).label)} over the samples with both: 1 or −1 is the same ranking of the samples, 0 none. Aligned ρ turns a statistic that falls as objects cluster (Clark–Evans), so a positive value agrees with clustering.`} data={{ columns: ["Statistic", "Spearman ρ", "Aligned ρ", "Samples"], rows: found.map((c) => [metricInfo(c.column, tool).label, rhoText(c.rho), rhoText(alignedRho(c.column, c.rho)), c.n]) }}>
        <DotChart rows={rows} axis={{ title: "Spearman ρ", format: "number", domain: [-1, 1] }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
      </ChartFrame>
      <Consensus {...{ table, tool, spec, order, control, reference, others }} />
      <Separation {...{ table, tool, spec, order, reference, others }} />
    </section>
  );
}

/** The spread's Gini against the clustering statistics' consensus, a point per sample coloured by condition, with its ρ. */
function Consensus({ table, tool, spec, order, control, reference, others }: Props & { reference: string; others: readonly string[] }) {
  const { table: scored, used } = withConsensus(countedRows(table), others);
  if (!used.length) return null;
  const xi = scored.columns.indexOf(CONSENSUS);
  const yi = scored.columns.indexOf(reference);
  const pairs = scored.rows.flatMap((r) => {
    const [x, y] = [asFinite(r[xi]), asFinite(r[yi])];
    return x !== null && y !== null ? [[x, y] as const] : [];
  });
  const rho = spearman(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
  const y = columnSpec(tool, reference);
  const x = { label: `Clustering consensus (mean z of ${used.length} statistics)`, format: "number" as const };
  const help = `Each sample's mean z-score over ${used.map((c) => inProse(metricInfo(c, tool).label)).join(", ")}, each turned so that higher is more clustered. Spearman ρ ${rhoText(rho)} over ${pairs.length} samples.`;
  return <ScatterChart groups={scatterGroups(scored, { x: CONSENSUS, y: reference, group: spec.groupColumn, label: spec.labelColumn }, order, undefined, control)} x={x} y={y} title={`${y.label} against the clustering consensus`} help={help} />;
}

/** For two conditions: how well the spread and each clustering statistic tell them apart (AUC). */
function Separation({ table, tool, spec, order, reference, others }: Omit<Props, "control"> & { reference: string; others: readonly string[] }) {
  const counted = countedRows(table);
  const gi = counted.columns.indexOf(spec.groupColumn);
  const present = [...new Set(counted.rows.map((r) => String(r[gi])))];
  const groups = [...order.filter((g) => present.includes(g)), ...present.filter((g) => !order.includes(g))];
  const found = separations(counted, [reference, ...others], spec.groupColumn, groups);
  if (!found.length) return null;
  const title = `How well each tells ${groups[0]} from ${groups[1]}`;
  const rows: DotRow[] = found.map((c) => ({ key: c.column, label: metricInfo(c.column, tool).label, value: c.auc, note: c.auc === null ? "no samples in one condition" : `AUC ${c.auc.toFixed(3)}, n = ${c.n}` }));
  return (
    <ChartFrame title={title} help="The area under the ROC curve: how often a sample of one condition lies beyond one of the other, the larger way round. 0.5 is chance, 1 tells every pair apart." data={{ columns: ["Statistic", "AUC", "Samples"], rows: found.map((c) => [metricInfo(c.column, tool).label, c.auc === null ? "—" : c.auc.toFixed(3), c.n]) }}>
      <DotChart rows={rows} axis={{ title: "AUC", format: "number", domain: [0.5, 1] }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
    </ChartFrame>
  );
}
