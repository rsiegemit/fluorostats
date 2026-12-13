import { useState } from "react";
import { useTable } from "@/api/hooks";
import { type AnalysisId, ROLE, type Run, type Table } from "@/api/types";
import { Segmented, Skeleton } from "@/components";
import { fmtNumber, fmtPercent, MISSING, withoutAside } from "@/lib/format";
import { inProse, metricInfo, metricValue } from "@/lib/metrics";
import { PROFILE_VIEWS, StackProfiles, type ProfileView } from "./DepthSections";
import { PairedChart } from "./PairedChart";
import { PROFILE_H, ProfileChart, type XAxis } from "./ProfileChart";
import { columnSpec, fileNamed, profileSeries, type SummarySpec } from "./summaryModel";
import { groupDifferences, meanDifference, methodWords, pairedRows, projectionNote, regimeRows, shortcutBias, shortcutRows, shortcutVerdict, SHORTCUTS, stacksOnly, VIABILITY_SHORTCUTS, type RegimeRow } from "./viabilityModel";
import { ChartFrame } from "./ChartFrame";
import { DotChart } from "./DotChart";
import s from "./SummaryTab.module.css";
import t from "./ContrastsTable.module.css";
import x from "./extras.module.css";
import { countReasonText } from "./columnNames";
import { columnLabel } from "@/lib/columnLabel";

/** A pair of readouts of the same stacks, as a paired chart with the mean difference in words. */
/**
 * Each condition's gap after the sentence that says which way it goes ("… lower than …: 8.9 points in A, 4.1 in B"):
 * unsigned, never a double negative ("lower …: -8.9"); when any condition's gap runs the other way, every condition says
 * its own (paper 10, r15 Live/Dead R14-5).
 */
export function eachGap(each: readonly { group: string; diff: number }[], overall: number): string {
  const mixed = each.some((g) => g.diff !== 0 && Math.sign(g.diff) !== Math.sign(overall));
  return each
    .map((g) => {
      const way = mixed && g.diff !== 0 ? `${g.diff > 0 ? "higher" : "lower"} ` : "";
      return `${(Math.abs(g.diff) * 100).toFixed(1)} points ${way}in ${g.group}`;
    })
    .join(", ");
}

function Pair({ table, tool, columns, title, order, control }: { table: Table; tool: AnalysisId; columns: [string, string]; title: string; order: string[]; control: string | null }) {
  const rows = pairedRows(table, columns, order, control);
  if (!rows.some((r) => r.a !== null || r.b !== null)) return null;
  const [a, b] = columns.map((c) => columnSpec(tool, c)) as [ReturnType<typeof columnSpec>, ReturnType<typeof columnSpec>];
  const diff = meanDifference(rows);
  // the gap per condition, as a paper reports it (the pooled mean hides that it grows with the condition)
  const each = groupDifferences(rows);
  return (
    <div className={x.pair}>
      <PairedChart rows={rows} a={a} b={b} title={title} />
      {diff !== null && (
        <p className={x.note}>
          On average {inProse(b.label)} is {fmtNumber(Math.abs(diff) * 100, 1)} percentage points {diff >= 0 ? "higher" : "lower"} than{" "}
          {inProse(a.label)}
          {each.length > 1 ? `: ${eachGap(each, diff)}` : ""}.
        </p>
      )}
    </div>
  );
}

/** Count-based against area-based viability, the flat projection against 3D, and the counting regime per stack. */
/** A per-sample table's primary samples only (role "primary", or every row of a table with no role column). */
export function primaryRows(table: Table): Table {
  const ri = table.columns.indexOf("role");
  return ri < 0 ? table : { ...table, rows: table.rows.filter((r) => r[ri] !== ROLE.aux) };
}

export function ViabilitySection({ table: all, tool, order, control }: { table: Table; tool: AnalysisId; order: string[]; control: string | null }) {
  // the samples the means and tests count: a stack kept out of the statistics (an extra field) never feeds these checks
  const table = primaryRows(all);
  // the 3D-against-flat checks read stacks only: a single plane has nothing to flatten
  const stacks = stacksOnly(table);
  const regimes = regimeRows(table, order);
  const has = (c: string) => table.columns.includes(c);
  if (!(has("viability_count_consensus") || (has("live_frac_3d") && stacks.rows.length > 0) || regimes.length)) return null;
  return (
    <section className={s.section} aria-labelledby="viability-title">
      <h2 id="viability-title" className={s.h2}>
        Counting and projection checks
      </h2>
      <p className={s.lede}>The same stacks read two ways: where they sit far apart, say which readout you report.</p>
      <div className={s.grid}>
        <Pair table={table} tool={tool} columns={["viability_area", "viability_count_consensus"]} title="Viability: by area and by count" order={order} control={control} />
        <Pair table={stacks} tool={tool} columns={["live_frac_3d", "live_frac_mip"]} title="Live signal: in 3D and flattened" order={order} control={control} />
      </div>
      <Shortcuts table={stacks} order={order} control={control} />
      {regimes.length > 0 && <RegimeTable rows={regimes} />}
    </section>
  );
}

type ShortcutView = "viability" | "coverage";
/** A measure's name from the dictionary without its qualifier: "Viability (3D, voxelwise)" → "Viability". */
const bare = (column: string) => withoutAside(metricInfo(column).label);
const SHORTCUT_VIEWS: { value: ShortcutView; label: string }[] = [
  { value: "viability", label: bare("viability_3d") },
  { value: "coverage", label: bare("live_cov_frac") },
];

/**
 * The paper's 2D-shortcut comparison: each condition's viability (live / (live + dead)) in 3D and by every
 * 2D reduction the run read, each reduction's bias against 3D in words; live coverage the same way beside it.
 */
function Shortcuts({ table, order, control }: { table: Table; order: string[]; control: string | null }) {
  const viability = shortcutRows(table, order, control, VIABILITY_SHORTCUTS);
  const [view, setView] = useState<ShortcutView>("viability");
  const shown: ShortcutView = viability.length ? view : "coverage";
  const readouts = shown === "viability" ? VIABILITY_SHORTCUTS : SHORTCUTS;
  const rows = shown === "viability" ? viability : shortcutRows(table, order, control);
  if (rows.length === 0) return null;
  // the live share of a volume and of its projection are one quantity: "live fraction", never "live volume fraction" for
  // projected coverage; with the shortcuts off the chart is the projection alone against 3D (r13 walk-3 R13-9)
  const what = shown === "viability" ? bare("viability_3d") : "Live fraction";
  const title = `${viability.length ? "2D shortcuts" : "Projection"} against 3D: ${what.toLowerCase()}`;
  const help =
    shown === "viability"
      ? "Each condition's mean viability (live as a share of live plus dead), the line through it ± one standard error: voxelwise in the whole volume (3D), and as each flat reduction of the same masks reads it."
      : "Each condition's mean live fraction, the line through it ± one standard error: in the whole volume (3D), and as a flat image reads it.";
  return (
    <div className={x.pair}>
      {viability.length > 0 && <Segmented label="2D shortcuts compare" size="sm" value={shown} onChange={setView} options={SHORTCUT_VIEWS} />}
      <p className={s.lede}>{shown === "viability" ? shortcutBias(table, readouts, order) : shortcutVerdict(table, order)}</p>
      {shown === "viability" && projectionNote(table, order) && <p className={s.lede}>{projectionNote(table, order)}</p>}
      <ChartFrame title={title} help={help} data={{ columns: ["Readout", "Condition", "Mean"], rows: rows.map((r) => [r.label, r.sub ?? "", r.note ?? ""]) }}>
        <DotChart rows={rows} axis={{ title: what, format: "percent", ...(shown === "viability" ? { domain: [0, 1] as [number, number] } : {}) }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}, ${r.sub}: ${r.note}`).join("; ")}`} />
      </ChartFrame>
    </div>
  );
}

const DEPTH_MEASURES = ["viability_by_z", "live_by_z", "dead_by_z"] as const;
type DepthMeasure = (typeof DEPTH_MEASURES)[number];
/** The per-depth tables count depth from the first slice (z index × slice spacing), not from a detected surface. */
const FROM_FIRST_SLICE: XAxis = { title: "Depth from the first slice (µm)", noun: "depth", read: (d) => `${fmtNumber(d)} µm deep` };

/** Live, dead and viability in every slice against depth: the condition means ± SEM, or every stack's own line. */
export function ViabilityDepthSection({ run, spec, order, control }: { run: Run; spec: SummarySpec; order: string[]; control: string | null }) {
  const [measure, setMeasure] = useState<DepthMeasure>("viability_by_z");
  const [view, setView] = useState<ProfileView>("mean");
  const meansFile = spec.depthProfiles ? fileNamed(run.files, spec.depthProfiles) : null;
  const stacksFile = spec.stackDepthProfiles ? fileNamed(run.files, spec.stackDepthProfiles) : null;
  const means = useTable(meansFile?.path ?? null);
  const stacks = useTable(view === "stacks" ? (stacksFile?.path ?? null) : null);
  if (!meansFile) return null;
  const source = view === "mean" ? means : stacks;
  const axis = metricInfo(measure).label;
  return (
    <section className={s.section} aria-labelledby="viability-depth-title">
      <div className={s.sectionHead}>
        <h2 id="viability-depth-title" className={s.h2}>
          Live and dead by depth
        </h2>
        <div className={x.controls}>
          {stacksFile && (
            <Segmented
              label="Depth profiles shown"
              size="sm"
              value={view}
              onChange={setView}
              options={PROFILE_VIEWS}
            />
          )}
          <Segmented label="Depth measure" size="sm" value={measure} onChange={setMeasure} options={DEPTH_MEASURES.map((m) => ({ value: m, label: metricInfo(m).label }))} />
        </div>
      </div>
      <p className={s.lede}>
        {metricInfo(measure).help} Measured in every slice of the thresholded stack.{" "}
        {view === "mean" ? "Each line is a condition's mean over its stacks; shaded: ± one standard error." : "One line per stack, coloured and patterned by condition."}{" "}
        A fall with depth can be optics (deeper slices are dimmer) unless the run corrected for dimming with depth.
      </p>
      <div className={s.chartCard}>
        {source.isPending ? (
          <Skeleton height={PROFILE_H} />
        ) : source.isError ? (
          <p>{source.error.message}</p>
        ) : view === "mean" ? (
          <ProfileChart series={profileSeries(source.data, measure, order, control)} axis={axis} x={FROM_FIRST_SLICE} format="percent" />
        ) : (
          <StackProfiles table={source.data} measure={measure} order={order} control={control} axis={axis} x={FROM_FIRST_SLICE} format="percent" />
        )}
      </div>
    </section>
  );
}

function RegimeTable({ rows }: { rows: RegimeRow[] }) {
  // the library's reason for each stack's counting, when the run wrote one (r10 cells I-g)
  const reasons = rows.some((r) => r.reason);
  const head = (column: string) => (
    <th scope="col" className={t.r} title={metricInfo(column).help}>
      {metricInfo(column).label}
    </th>
  );
  return (
    <div className={x.regime}>
      <h3 className={x.h3}>Counting method per stack</h3>
      <p className={s.lede} title="Crowded images merge touching cells into one blob, so the counting methods disagree there.">
        The counting each stack calls for, from its signal-to-noise and crowding.
      </p>
      <div className={t.scroll}>
        <table className={t.table}>
          <thead>
            <tr>
              <th scope="col">Sample</th>
              <th scope="col">Condition</th>
              <th scope="col">{columnLabel("regime_method", null)}</th>
              {head("regime_snr")}
              {head("regime_crowding")}
              {head("viability_count_spread")}
              {reasons && <th scope="col">Why</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.group}-${r.stack}-${i}`}>
                <th scope="row">{r.stack}</th>
                <td>{r.group}</td>
                <td>{methodWords(r.method)}</td>
                <td className={t.r}>{metricValue(metricInfo("regime_snr"), r.snr).value}</td>
                <td className={t.r}>{metricValue(metricInfo("regime_crowding"), r.crowding).value}</td>
                <td className={t.r}>{fmtPercent(r.spread, 1, true)}</td>
                {reasons && <td className={t.text}>{r.reason ? countReasonText(r.reason) : MISSING}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
