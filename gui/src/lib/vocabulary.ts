// The package's name vocabularies, as the running engine serves them (`GET /api/vocabulary`): dyes.json (channel
// names read as dyes), blank_words.json (file names that may mark a blank), units.json (the units and words of a
// condition's name) and measures.json (each output column's label, unit and help). An edit to any of them in the
// installed package reaches the interface without a rebuild. The copies built in are used only until the server answers, as
// `trendMin` and `omnibusMin` keep theirs (`api/client.ts` takes the served ones at start-up, with the catalog).

import shippedBlankWords from "../../../src/fluorostats/blank_words.json";
import shippedDyes from "../../../src/fluorostats/dyes.json";
import shippedMeasures from "../../../src/fluorostats/measures.json";
import shippedUnits from "../../../src/fluorostats/units.json";

export type Dyes = typeof shippedDyes;
export type BlankWords = typeof shippedBlankWords;
export interface Vocabulary {
  dyes: Dyes;
  blank_words: BlankWords;
  units: typeof shippedUnits;
  measures: typeof shippedMeasures;
}

/** The copies built in: the vocabularies until the server answers. */
export const SHIPPED: Vocabulary = { dyes: shippedDyes, blank_words: shippedBlankWords, units: shippedUnits, measures: shippedMeasures };

let served: Vocabulary = SHIPPED;

/** Take the vocabularies the server serves. */
export function takeVocabulary(v: Vocabulary): void {
  served = v;
}

/** A value built from the vocabularies (its regular expressions), rebuilt once each time new ones are taken. */
export function fromVocabulary<T>(build: (v: Vocabulary) => T): () => T {
  let at: Vocabulary | null = null;
  let value: T;
  return () => {
    if (at !== served) {
      at = served;
      value = build(served);
    }
    return value;
  };
}
