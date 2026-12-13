import { SIGNIFICANT, deltaText } from "./board/words";
import { ChartFrame } from "./ChartFrame";
import { DotChart, KeyItem } from "./DotChart";
import { fmtP, notTested } from "./ContrastsTable";
import { DELTA_ZONES, effectRows, severalPairs } from "./statsRows";
import { DELTA_THRESHOLDS, contrastLabel, deltaSize, type Contrast, type MetricSpec } from "./summaryModel";
import s from "./charts.module.css";
import { MISSING } from "@/lib/format";

const signed = deltaText;

/** Cliff's δ of every test as a dot on −1 … +1, the size zones shaded, q < 0.05 as a filled dot. */
export function EffectChart({ tests, metrics, title = "How far apart the conditions are (Cliff's δ)" }: { tests: Contrast[]; metrics: readonly MetricSpec[]; title?: string }) {
  const rows = effectRows(tests, metrics);
  const pairs = severalPairs(tests);
  const first = tests[0]!;
  const side = pairs ? "the first condition of the pair" : first.a;
  const other = pairs ? "the second" : first.b;
  const describe = rows
    .slice(0, 12)
    .map((r) => `${r.label}${r.sub ? ` (${r.sub})` : ""}: ${r.value === null ? r.note : `δ ${signed(r.value)}, ${r.note}`}`)
    .join("; ");
  const data = {
    columns: ["Measure", "Conditions", "n", "Cliff's δ", "Size", "p", "q"],
    rows: tests.map((t) => [
      contrastLabel(t, metrics),
      `${t.a} vs ${t.b}`,
      `${t.nA ?? MISSING} vs ${t.nB ?? MISSING}`,
      signed(t.delta),
      t.p === null ? notTested(t) : t.delta === null ? MISSING : deltaSize(t.delta),
      fmtP(t.p),
      fmtP(t.q),
    ]),
  };
  return (
    <ChartFrame
      title={title}
      help={`Right of 0: ${side} tends higher; left: ${other}. ±1 means the two never overlap.`}
      data={data}
      legend={
        <ul className={s.keys} aria-label="Key">
          <KeyItem mark="filled">{`q < ${SIGNIFICANT}`}</KeyItem>
          <KeyItem mark="hollow">{`q ≥ ${SIGNIFICANT}`}</KeyItem>
          <li title={`|δ| from ${DELTA_THRESHOLDS.join(", ")}`}>Faint bands: small, medium, large δ</li>
        </ul>
      }
    >
      <DotChart rows={rows} axis={{ title: "Cliff's δ", format: "number", domain: [-1.1, 1.1], reference: 0 }} zones={DELTA_ZONES} ariaLabel={`Cliff's δ per measure. ${describe}`} />
    </ChartFrame>
  );
}
