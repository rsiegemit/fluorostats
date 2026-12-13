// Compare conditions, in words: the verdict on one pair, its three facts, the honest
// note on small samples, and the other pairs strongest first. Reads the run's own
// tests (contrasts.csv) and per-sample values; runs no test.

import { isClear } from "@/lib/format";
import { deltaSize, deltaWords, minimumP, type Contrast, type MetricSpec, type StripGroup } from "../summaryModel";
import { eachText, notTestedText, shortGroups, shortTests, whyUntested } from "./findings";
import { above, deltaOf, deltaText, higherOf, meanText, runTest, qText, said, saidFirst, samplesText, statText, strongestFirst, type TestFamily, familyText } from "./words";

type Metric = Pick<MetricSpec, "format" | "unit">;

export interface Fact {
  value: string;
  label: string;
}

export interface Pair {
  a: string;
  b: string;
}

/**
 * The pair Compare opens on: the strongest test involving the control; else the pair the panel's finding names
 * (`finding`, highest against lowest) when the run tested it, so the card and Compare speak of one pair; else the
 * strongest test, else the first two conditions.
 */
export function defaultPair(tests: readonly Contrast[], names: readonly string[], control: string | null, finding: Pair | null = null): Pair | null {
  const ran = strongestFirst(tests);
  if (!control && finding && ran.some((t) => runTest([t], finding.a, finding.b))) return finding;
  const best = (control ? ran.find((t) => t.a === control || t.b === control) : undefined) ?? ran[0];
  if (best) return best.b === control ? { a: best.a, b: best.b } : best.a === control ? { a: best.b, b: best.a } : { a: best.a, b: best.b };
  return names.length >= 2 ? { a: names[0]!, b: names[1]! } : null;
}

/** The serif verdict: which condition is higher, and whether that is a clear result. */
export function verdict(metric: Metric, fullA: StripGroup, fullB: StripGroup, fullTests: readonly Contrast[]): string {
  const [a, b] = shortGroups([fullA, fullB]) as [StripGroup, StripGroup];
  const tests = shortTests(fullTests);
  if (a.mean === null || b.mean === null) return `${saidFirst(a.mean === null ? a.name : b.name)} has no sample with a value.`;
  const t = runTest(tests, a.name, b.name);
  const [hi, lo] = a.mean >= b.mean ? [a, b] : [b, a];
  // means equal as shown: neither is higher
  if (meanText(hi.mean, metric) === meanText(lo.mean, metric)) {
    const tail = t && t.q !== null ? ", and the samples overlap." : `. ${notTestedText(whyUntested([a, b], t))}`;
    return `${saidFirst(a.name)} and ${said(b.name)} have the same mean (${meanText(a.mean, metric)})${tail}`;
  }
  const every = above(hi, lo);
  const means = `(${meanText(hi.mean, metric)} against ${meanText(lo.mean, metric)})`;
  if (t && isClear(t.q)) return every ? `Every ${said(hi.name)} sample is above every ${said(lo.name)} sample.` : `${saidFirst(hi.name)} is higher than ${said(lo.name)} ${means}.`;
  if (!t || t.q === null) return `${saidFirst(hi.name)} has the higher mean ${means}. ${notTestedText(whyUntested([a, b], t))}`;
  if (every) return `Every ${said(hi.name)} sample is above every ${said(lo.name)} sample, but with ${eachText(hi, lo)} the difference isn't clear.`;
  return `${saidFirst(hi.name)} has the higher mean ${means}, but the samples overlap and the difference isn't clear.`;
}

/** A pair's test read the way round the pair was chosen (`a` first): δ of the first against the second, as the lead above it reads. */
function chosenWay(t: Contrast | null, a: string): Contrast | null {
  if (!t || t.a === a) return t;
  return { ...t, a: t.b, b: t.a, nA: t.nB, nB: t.nA, delta: t.delta === null ? null : -t.delta };
}

/** Cliff's δ explained once, in place, read the way round the pair is chosen. */
function deltaLabel(t: Contrast): string {
  if (t.delta === null) return `${deltaOf(t)}, not computed`;
  if (Math.abs(t.delta) === 1) return `${deltaOf(t)}, the largest it can be: ${higherOf(t)} higher, no sample overlaps`;
  return `${deltaOf(t)}: ${deltaWords(t.delta, t.a, t.b, t.q)}`;
}

/** The three facts: the means, Cliff's δ and q (with p before correcting across the measure's `family`). */
export function compareFacts(metric: Metric, a: StripGroup, b: StripGroup, tests: readonly Contrast[], family: TestFamily): Fact[] {
  const t = chosenWay(runTest(tests, a.name, b.name), a.name);
  const facts: Fact[] = [{ value: meanText(a.mean, metric), label: `mean in ${said(a.name)}, against ${meanText(b.mean, metric)} in ${said(b.name)}` }];
  if (!t) return facts;
  facts.push({ value: deltaText(t.delta), label: deltaLabel(t) });
  const before = family.n > 1 ? `before the Benjamini–Hochberg correction over ${familyText(family)}` : "from a single test";
  facts.push({ value: qText(t.q), label: t.p === null ? `not tested${t.reason ? `: ${t.reason}` : ""}` : `${qText(t.p, "p")} ${before}` });
  return facts;
}

/** The honest note on small samples (null with five or more each): the smallest p the test can reach. */
export function smallSampleNote(a: StripGroup, b: StripGroup): string | null {
  if (Math.min(a.n, b.n) >= 5) return null;
  const floor = statText(minimumP(a.n, b.n));
  return `${samplesText(a.n)} against ${b.n}. The smallest p this test can reach is ${floor} before correction, so few samples limit what q can show.`;
}

interface PairRow extends Pair {
  phrase: string;
  q: number | null;
}

/** Every other tested pair of the measure, strongest first, with its direction in words, a condition named as `say` names it (a pair keeps its own names). */
export function otherPairs(groups: readonly StripGroup[], tests: readonly Contrast[], current: Pair, say: (name: string) => string = (name) => name): PairRow[] {
  const byName = new Map(groups.map((g) => [g.name, g]));
  const same = (t: Contrast) => (t.a === current.a && t.b === current.b) || (t.a === current.b && t.b === current.a);
  return strongestFirst(tests)
    .filter((t) => !same(t))
    .map((t) => {
      const [ga, gb] = [byName.get(t.a), byName.get(t.b)];
      const hiFirst = (t.delta ?? 0) >= 0;
      const [hi, lo] = hiFirst ? [ga, gb] : [gb, ga];
      const name = hiFirst ? t.a : t.b;
      // "higher on average" only when the means agree with δ; Cliff's δ alone says its samples tend higher (r10 injection N2)
      const meansAgree = !!hi && !!lo && hi.mean !== null && lo.mean !== null && hi.mean > lo.mean;
      const phrase = t.delta !== null && deltaSize(t.delta) === "negligible" ? "Little difference" : hi && lo && above(hi, lo) ? `${say(name)} higher in every sample` : meansAgree ? `${say(name)} higher on average` : `${say(name)} tends higher`;
      return { a: t.a, b: t.b, phrase, q: t.q };
    });
}
