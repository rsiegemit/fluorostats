import { formatNumber } from "./tableModel";
import { contrastLabel, deltaWords, minimumP, type Contrast, type MetricSpec } from "./summaryModel";
import s from "./ContrastsTable.module.css";

const fmtP = (p: number | null) => (p === null ? "—" : p < 0.001 ? "< 0.001" : formatNumber(p));

const REASONS: Record<string, string> = {
  "n<2": "not tested: a condition has fewer than two samples with a value",
};

/** The two-group tests with what p, q and Cliff's δ mean, in plain words. */
export function ContrastsTable({ tests, metrics }: { tests: Contrast[]; metrics: readonly MetricSpec[] }) {
  return (
    <div className={s.wrap}>
      <div className={s.scroll}>
        <table className={s.table}>
          <ContrastsHead />
          <tbody>
            {tests.map((t, i) => (
              <ContrastRow key={`${t.metric}-${t.window}-${i}`} test={t} metrics={metrics} />
            ))}
          </tbody>
        </table>
      </div>
      <ContrastNotes tests={tests} />
    </div>
  );
}

function ContrastsHead() {
  return (
    <thead>
      <tr>
        <th scope="col">Measure</th>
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

function ContrastRow({ test: t, metrics }: { test: Contrast; metrics: readonly MetricSpec[] }) {
  return (
    <tr>
      <th scope="row">{contrastLabel(t, metrics)}</th>
      <td className={s.r}>
        {t.nA ?? "—"} vs {t.nB ?? "—"}
      </td>
      <td className={s.r}>{fmtP(t.p)}</td>
      <td className={s.r}>{fmtP(t.q)}</td>
      <td className={s.r}>{t.delta === null ? "—" : `${t.delta > 0 ? "+" : ""}${formatNumber(t.delta)}`}</td>
      <td className={s.words}>{t.p === null ? (REASONS[t.reason] ?? (t.reason ? `not tested: ${t.reason}` : "not tested")) : deltaWords(t.delta, t.a, t.b)}</td>
    </tr>
  );
}

/** What each column means, and the smallest p the sample sizes allow. */
function ContrastNotes({ tests }: { tests: Contrast[] }) {
  const sizes = tests.filter((t) => t.nA !== null && t.nB !== null && t.p !== null);
  const floor = sizes.length ? Math.min(...sizes.map((t) => minimumP(t.nA!, t.nB!))) : null;
  const first = tests[0]!;
  return (
    <dl className={s.notes}>
      <div>
        <dt>Comparison</dt>
        <dd>
          {first.a} against {first.b}
          {first.test ? `, ${first.test}` : ""}.
        </dd>
      </div>
      <div>
        <dt>p</dt>
        <dd>How surprising a difference this large would be if the two conditions were really the same. Smaller is stronger evidence.</dd>
      </div>
      <div>
        <dt>q</dt>
        <dd>
          p adjusted because several measures were tested at once{first.correction ? ` (${first.correction})` : ""}. Use q, not p, to
          decide what to call significant.
        </dd>
      </div>
      <div>
        <dt>Cliff's δ</dt>
        <dd>
          How often a sample from {first.a} is higher than one from {first.b}, minus how often it is lower: from −1 to +1, where 0 means
          neither tends higher and ±1 means the two never overlap.
        </dd>
      </div>
      {floor !== null && floor > 0.05 && (
        <div className={s.floor}>
          <dt>Limit</dt>
          <dd>
            With these sample sizes the smallest p this test can give is {formatNumber(floor)}, so no difference can reach p &lt; 0.05,
            however clear. Look at the effect size and the per-sample values, and add samples for a decisive test.
          </dd>
        </div>
      )}
    </dl>
  );
}
