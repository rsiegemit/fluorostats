import { SIGNIFICANT, deltaText, isSecondary, statText } from "./board/words";
import { TableScroll } from "./TableScroll";
import { SEPARATELY } from "@/lib/copy";
import { MISSING, isClear } from "@/lib/format";
import { contrastLabel, deltaSize, deltaWords, minimumP, type Contrast, type MetricSpec } from "./summaryModel";
import { correctionText } from "./columnNames";
import s from "./ContrastsTable.module.css";
import { reasonInWords } from "@/lib/sameValues";

/** p or q to two significant figures, in scientific notation when tiny. */
export const fmtP = statText;

const REASONS: Record<string, string> = {
  "n<2": "not tested: a condition has fewer than two samples with a value",
  "all values tied": "not tested: every sample has the same value",
};

// a twin's reason ("same values as …") in words, naming the measure tested in its place (r15 correctness N4)
export const notTested = (t: Contrast) => REASONS[t.reason] ?? (t.reason ? `not tested: ${reasonInWords(t.reason, t.metric, null, t.window !== "")}` : "not tested");

/** The tests between conditions with what p, q and Cliff's δ mean, in plain words; a pair column when several pairs were tested. */
/** `caption` names the table for a screen reader's list of tables, never "table, table" (r13 a11y L10). */
export function ContrastsTable({ tests, metrics, caption }: { tests: Contrast[]; metrics: readonly MetricSpec[]; caption: string }) {
  const pairs = new Set(tests.map((t) => `${t.a}\u0000${t.b}`)).size > 1;
  return (
    <div className={s.wrap}>
      <TableScroll label={caption}>
        <table className={s.table}>
          <caption className="visually-hidden">{caption}</caption>
          <ContrastsHead pairs={pairs} />
          <tbody>
            {tests.map((t, i) => (
              // the measure is printed once, at the head of its block of rows
              <ContrastRow
                key={`${t.metric}-${t.window}-${t.a}-${t.b}-${i}`}
                test={t}
                metrics={metrics}
                pairs={pairs}
                first={i === 0 || contrastLabel(tests[i - 1]!, metrics) !== contrastLabel(t, metrics)}
              />
            ))}
          </tbody>
        </table>
      </TableScroll>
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

/** A tested pair in words: which condition tends higher and, when q does not reach 0.05, that the difference is not clear. */
function inWords(t: Contrast): string {
  const words = deltaWords(t.delta, t.a, t.b, t.q, t.afterRun);
  const unclear = t.q !== null && !isClear(t.q) && t.delta !== null && deltaSize(t.delta) !== "negligible";
  return unclear ? `${words}, not clear (q = ${fmtP(t.q)})` : words;
}

function ContrastRow({ test: t, metrics, pairs, first }: { test: Contrast; metrics: readonly MetricSpec[]; pairs: boolean; first: boolean }) {
  const label = contrastLabel(t, metrics);
  return (
    <tr className={first ? s.groupStart : undefined}>
      <th scope="row">{first ? label : <span className="visually-hidden">{label}</span>}</th>
      {pairs && (
        <td className={s.pair}>
          {t.a} vs {t.b}
        </td>
      )}
      <td className={s.r}>
        {t.nA ?? MISSING} vs {t.nB ?? MISSING}
      </td>
      <td className={s.r}>{fmtP(t.p)}</td>
      <td className={s.r}>{fmtP(t.q)}</td>
      <td className={s.r}>{deltaText(t.delta)}</td>
      {/* a measure switched on for the run is corrected in its own family: said on its row, as on its panel (walk-4 N5) */}
      <td className={s.words}>{t.p === null ? notTested(t) : isSecondary(t) ? `${inWords(t)} · ${SEPARATELY}` : inWords(t)}</td>
    </tr>
  );
}

/** Whether a test is a rank test (Mann–Whitney), whose smallest possible p is set by the sample sizes alone. */
const isRankTest = (t: Contrast) => /mann.?whitney/i.test(t.test);

/** The smallest p the sample sizes allow a rank test, when it cannot reach 0.05; what each column means, folded away. */
function ContrastNotes({ tests, pairs }: { tests: Contrast[]; pairs: boolean }) {
  const sizes = tests.filter((t) => t.nA !== null && t.nB !== null && t.p !== null && isRankTest(t));
  const floor = sizes.length ? Math.min(...sizes.map((t) => minimumP(t.nA!, t.nB!))) : null;
  return (
    <>
      {floor !== null && !isClear(floor) && (
        <dl className={s.notes}>
          <FloorNote floor={floor} />
        </dl>
      )}
      <details className={s.more}>
        <summary>What n, p, q and Cliff's δ mean</summary>
        <ColumnNotes tests={tests} pairs={pairs} />
      </details>
    </>
  );
}

function ColumnNotes({ tests, pairs }: { tests: Contrast[]; pairs: boolean }) {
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
          p adjusted because several {pairs ? "measures and pairs" : "measures"} were tested at once{first.correction ? ` (${correctionText(first.correction)})` : ""}.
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
    </dl>
  );
}

function FloorNote({ floor }: { floor: number }) {
  return (
    <div className={s.floor}>
      <dt>Limit</dt>
      <dd>
        With these sample sizes the smallest p this test can give is {statText(floor)}, so no difference can reach p &lt; {SIGNIFICANT}, however
        clear. Look at the effect size and the per-sample values, and add samples for a decisive test.
      </dd>
    </div>
  );
}
