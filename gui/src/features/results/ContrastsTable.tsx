import { formatNumber } from "./tableModel";
import { contrastLabel, deltaWords, minimumP, type Contrast, type MetricSpec } from "./summaryModel";
import s from "./ContrastsTable.module.css";

export const fmtP = (p: number | null) => (p === null ? "—" : p < 0.001 ? "< 0.001" : formatNumber(p));

const REASONS: Record<string, string> = {
  "n<2": "not tested: a condition has fewer than two samples with a value",
  "all values tied": "not tested: every sample has the same value",
};

export const notTested = (t: Contrast) => REASONS[t.reason] ?? (t.reason ? `not tested: ${t.reason}` : "not tested");

/** The tests between conditions with what p, q and Cliff's δ mean, in plain words; a pair column when several pairs were tested. */
export function ContrastsTable({ tests, metrics }: { tests: Contrast[]; metrics: readonly MetricSpec[] }) {
  const pairs = new Set(tests.map((t) => `${t.a}\u0000${t.b}`)).size > 1;
  return (
    <div className={s.wrap}>
      <div className={s.scroll}>
        <table className={s.table}>
          <ContrastsHead pairs={pairs} />
          <tbody>
            {tests.map((t, i) => (
              <ContrastRow key={`${t.metric}-${t.window}-${t.a}-${t.b}-${i}`} test={t} metrics={metrics} pairs={pairs} />
            ))}
          </tbody>
        </table>
      </div>
      <ContrastNotes tests={tests} pairs={pairs} />
    </div>
  );
}

function ContrastsHead({ pairs }: { pairs: boolean }) {
  return (
    <thead>
      <tr>
        <th scope="col">Measure</th>
        {pairs && <th scope="col">Conditions</th>}
        <th scope="col" className={s.r}>
          n
        </th>
        <th scope="col" className={s.r}>
          p
        </th>
        <th scope="col" className={s.r}>
          q
        </th>
        <th scope="col" className={s.r}>
          Cliff's δ
        </th>
        <th scope="col">In words</th>
      </tr>
    </thead>
  );
}

function ContrastRow({ test: t, metrics, pairs }: { test: Contrast; metrics: readonly MetricSpec[]; pairs: boolean }) {
  return (
    <tr>
      <th scope="row">{contrastLabel(t, metrics)}</th>
      {pairs && (
        <td>
          {t.a} vs {t.b}
        </td>
      )}
      <td className={s.r}>
        {t.nA ?? "—"} vs {t.nB ?? "—"}
      </td>
      <td className={s.r}>{fmtP(t.p)}</td>
      <td className={s.r}>{fmtP(t.q)}</td>
      <td className={s.r}>{t.delta === null ? "—" : `${t.delta > 0 ? "+" : ""}${formatNumber(t.delta)}`}</td>
      <td className={s.words}>{t.p === null ? notTested(t) : deltaWords(t.delta, t.a, t.b)}</td>
    </tr>
  );
}

/** What each column means, and the smallest p the sample sizes allow. */
function ContrastNotes({ tests, pairs }: { tests: Contrast[]; pairs: boolean }) {
  const sizes = tests.filter((t) => t.nA !== null && t.nB !== null && t.p !== null);
  const floor = sizes.length ? Math.min(...sizes.map((t) => minimumP(t.nA!, t.nB!))) : null;
  const first = tests[0]!;
  const [a, b] = pairs ? ["the first condition", "the second"] : [first.a, first.b];
  return (
    <dl className={s.notes}>
      <div>
        <dt>Comparison</dt>
        <dd>
          {pairs ? "Every pair of conditions, one row per measure and pair" : `${first.a} against ${first.b}`}
          {first.test ? `, ${first.test}` : ""}.
        </dd>
      </div>
      <div>
        <dt>n</dt>
        <dd>Samples with a value in each condition.</dd>
      </div>
      <div>
        <dt>p</dt>
        <dd>How surprising a difference this large would be if the two conditions were really the same. Smaller is stronger evidence.</dd>
      </div>
      <div>
        <dt>q</dt>
        <dd>
          p adjusted because several {pairs ? "measures and pairs" : "measures"} were tested at once{first.correction ? ` (${first.correction})` : ""}.
          Use q, not p, to decide what to call significant.
        </dd>
      </div>
      <div>
        <dt>Cliff's δ</dt>
        <dd>
          How often a sample from {a} is higher than one from {b}, minus how often it is lower: from −1 to +1, where 0 means neither tends
          higher and ±1 means the two never overlap.
        </dd>
      </div>
      {floor !== null && floor > 0.05 && <FloorNote floor={floor} />}
    </dl>
  );
}

function FloorNote({ floor }: { floor: number }) {
  return (
    <div className={s.floor}>
      <dt>Limit</dt>
      <dd>
        With these sample sizes the smallest p this test can give is {formatNumber(floor)}, so no difference can reach p &lt; 0.05, however
        clear. Look at the effect size and the per-sample values, and add samples for a decisive test.
      </dd>
    </div>
  );
}
