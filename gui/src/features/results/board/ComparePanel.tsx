import { colorOf } from "./dotScales";
import { useCopy } from "@/lib/useCopy";
import { findingLead, longNames } from "./findings";
import { listedAs } from "./conditionNames";
import { omnibusHow, omnibusText } from "./omnibus";
import { compareFacts, otherPairs, smallSampleNote, verdict, type Fact, type Pair } from "./compare";
import { JournalDots } from "./JournalDots";
import { PairPicker } from "./PairPicker";
import { stackKey } from "./runFacts";
import { correctionPhrase, runTest, qLabel, qText } from "./words";
import { COPY_SENTENCE, PANEL_CHART_H, TOOLS } from "@/lib/tools";
import { Button } from "@/components";
import s from "./Board.module.css";
import { useOpenInExplore, WidePanel, type PanelContext } from "./WidePanel";

/** The facts in three columns: a number, and what it means under it. */
export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className={s.facts}>
      {facts.map((f) => (
        <div key={f.label}>
          <dt className={s.factValue}>{f.value}</dt>
          <dd className={s.factLabel}>{f.label}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Compare conditions, opened in place: the pair bracketed on the chart, the verdict, its facts and the other pairs. */
export function ComparePanel({ ctx }: { ctx: PanelContext }) {
  const { board, metric, groups } = ctx;
  const tests = board.testsOf(metric.column);
  const names = groups.map((g) => g.name);
  // the pair Plan was opened on, or Compare's default: the two tools never open on different pairs
  const pair = board.pairOf(metric.column);
  const setPair = (p: Pair | null) => board.setPair(metric.column, p);
  const { copy, label } = useCopy();
  const onOpen = useOpenInExplore(board);
  const a = groups.find((g) => g.name === pair?.a);
  const b = groups.find((g) => g.name === pair?.b);
  const t = pair ? runTest(tests, pair.a, pair.b) : null;
  // the pair's q alone: the verdict beside the chart says whether its samples overlap (r13 aes X7)
  const bracket = t ? qLabel(t.q) : null;
  // the words name the conditions as the results list does (r14 desktop L3); the chart and the pickers keep them whole
  const listed = listedAs(groups, tests);
  const [first, second] = [a, b].map((g) => (g ? listed.groups[groups.indexOf(g)] : undefined));
  const said = first && second ? verdict(metric, first, second, listed.tests) : "Choose two conditions to compare.";
  const family = board.familyOf(metric.column);
  const facts = first && second ? compareFacts(metric, first, second, listed.tests, family) : [];
  const note = a && b ? smallSampleNote(a, b) : null;
  const o = board.omnibusOf(metric.column);
  const omnibus = omnibusText(o, listed.groups);
  const sentence = [said, ...facts.map((f) => `${f.value}: ${f.label}.`), t?.test ? `${t.test}, ${correctionPhrase(family)}.` : "", omnibus ?? ""].filter(Boolean).join(" ");

  const left = (
    <>
      <p className={s.finding} title={longNames(groups, listed.groups)}>
        {/* only where the means lie: the tool's verdict says how the pair compares, once (r13 aes X7) */}
        {findingLead(metric, listed.groups, [])}
      </p>
      <JournalDots metric={metric} groups={groups} control={board.control} height={PANEL_CHART_H} pair={pair} bracket={bracket} stackOf={(l, g) => board.stacks.get(stackKey(g, l))} onOpen={onOpen} />
    </>
  );
  return (
    <WidePanel ctx={ctx} tool={TOOLS.compare.name} left={left} onCopy={() => void copy(sentence)} copyState={label(COPY_SENTENCE)}>
      {pair && <PairPicker lead="Compare" join="with" names={names} pair={pair} onChange={setPair} />}
      <p className={s.verdict}>{said}</p>
      <Facts facts={facts} />
      {omnibus && (
        <p className={`${s.caption} ${s.whole}`} title={o ? omnibusHow(o) : undefined}>
          {omnibus}
        </p>
      )}
      {note && (
        <div className={s.note}>
          <p>{`${note} ${TOOLS.plan.name} estimates how many would settle it.`}</p>
          <Button size="sm" className={s.noteAction} onClick={() => board.setOpen({ column: metric.column, tool: "plan" })}>
            {TOOLS.plan.name}
          </Button>
        </div>
      )}
      <OtherPairs ctx={ctx} pair={pair} say={listed.as} onPick={setPair} />
    </WidePanel>
  );
}

/** The other tested pairs, strongest first; a click compares that pair instead. */
function OtherPairs({ ctx, pair, say, onPick }: { ctx: PanelContext; pair: Pair | null; say: (name: string) => string; onPick: (p: Pair) => void }) {
  const { board, metric, groups } = ctx;
  if (!pair) return null;
  const rows = otherPairs(groups, board.testsOf(metric.column), pair, say);
  if (rows.length === 0) return null;
  const dot = (name: string) => <span className={s.dot} style={{ background: colorOf(groups.find((g) => g.name === name)) }} aria-hidden="true" />;
  return (
    <div className={s.pairs}>
      <h3 className={s.pairsHead}>The other pairs, strongest first</h3>
      <ul className={s.pairList}>
        {rows.map((r) => (
          <li key={`${r.a}|${r.b}`}>
            <button type="button" className={s.pairRow} onClick={() => onPick({ a: r.a, b: r.b })} title={say(r.a) !== r.a || say(r.b) !== r.b ? `${r.a} and ${r.b}` : undefined} aria-label={`Compare ${say(r.a)} with ${say(r.b)}: ${r.phrase}, ${qText(r.q)}`}>
              <span className={s.pairNames}>
                <span className={s.pairName}>
                  {dot(r.a)}
                  {say(r.a)}
                </span>
                <span className={s.pairPhrase}>and</span>
                <span className={s.pairName}>
                  {dot(r.b)}
                  {say(r.b)}
                </span>
              </span>
              <span className={s.pairPhrase}>{r.phrase}</span>
              <span className={s.pairQ}>{r.q === null ? "not tested" : qLabel(r.q)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
