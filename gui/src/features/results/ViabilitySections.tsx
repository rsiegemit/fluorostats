import type { AnalysisId, Table } from "@/api/types";
import { fmtNumber, fmtPercent } from "@/lib/format";
import { inProse, metricInfo, metricValue } from "@/lib/metrics";
import { PairedChart } from "./PairedChart";
import { columnSpec } from "./summaryModel";
import { meanDifference, methodWords, pairedRows, regimeRows, type RegimeRow } from "./viabilityModel";
import s from "./SummaryTab.module.css";
import t from "./ContrastsTable.module.css";
import x from "./extras.module.css";

/** A pair of readouts of the same stacks, as a paired chart with the mean difference in words. */
function Pair({ table, tool, columns, title, order }: { table: Table; tool: AnalysisId; columns: [string, string]; title: string; order: string[] }) {
  const rows = pairedRows(table, columns, order);
  if (!rows.some((r) => r.a !== null || r.b !== null)) return null;
  const [a, b] = columns.map((c) => columnSpec(tool, c)) as [ReturnType<typeof columnSpec>, ReturnType<typeof columnSpec>];
  const diff = meanDifference(rows);
  return (
    <div className={x.pair}>
      <PairedChart rows={rows} a={a} b={b} title={title} />
      {diff !== null && (
        <p className={x.note}>
          On average {inProse(b.label)} is {fmtNumber(Math.abs(diff) * 100, 1)} percentage points {diff >= 0 ? "higher" : "lower"} than{" "}
          {inProse(a.label)}.
        </p>
      )}
    </div>
  );
}

/** Count-based against area-based viability, the flat projection against 3D, and the counting regime per stack. */
export function ViabilitySection({ table, tool, order }: { table: Table; tool: AnalysisId; order: string[] }) {
  const regimes = regimeRows(table, order);
  const has = (c: string) => table.columns.includes(c);
  if (!(has("viability_count_consensus") || has("live_frac_3d") || regimes.length)) return null;
  return (
    <section className={s.section} aria-labelledby="viability-title">
      <h2 id="viability-title" className={s.h2}>
        Counting and projection checks
      </h2>
      <p className={s.lede}>
        The same stacks read two ways. Where the two readouts of a stack sit far apart, the choice of readout matters for these images:
        report the one that suits them, and say which.
      </p>
      <div className={s.grid}>
        <Pair table={table} tool={tool} columns={["viability_area", "viability_count_consensus"]} title="Viability: by area and by count" order={order} />
        <Pair table={table} tool={tool} columns={["live_frac_3d", "live_frac_mip"]} title="Live signal: in 3D and flattened" order={order} />
      </div>
      {regimes.length > 0 && <RegimeTable rows={regimes} />}
    </section>
  );
}

function RegimeTable({ rows }: { rows: RegimeRow[] }) {
  const head = (column: string) => (
    <th scope="col" className={t.r} title={metricInfo(column).help}>
      {metricInfo(column).label}
    </th>
  );
  return (
    <div className={x.regime}>
      <h3 className={x.h3}>Counting method per stack</h3>
      <p className={s.lede}>
        Which way of counting cells each stack's images call for, from how clean (signal-to-noise) and how crowded they are. Crowded
        images merge touching cells into one blob, so the counting methods disagree there.
      </p>
      <div className={t.scroll}>
        <table className={t.table}>
          <thead>
            <tr>
              <th scope="col">Sample</th>
              <th scope="col">Condition</th>
              <th scope="col">Counting suited to the images</th>
              {head("regime_snr")}
              {head("regime_crowding")}
              {head("viability_count_spread")}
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
                <td className={t.r}>{fmtPercent(r.spread)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
