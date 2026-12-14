// The package's vocabularies, as the running engine serves them (`GET /api/vocabulary`): dyes.json (channel names
// read as dyes), blank_words.json (file names that may mark a blank) and condition_colors.json (the palette the board
// and the figures draw from). An edit to any file in the installed package reaches the interface without a rebuild. The copies built in are used only until the server answers, as
// `trendMin` and `omnibusMin` keep theirs (`api/client.ts` takes the served ones at start-up, with the catalog).

import shippedBlankWords from "../../../src/fluorostats/blank_words.json";
import shippedColors from "../../../src/fluorostats/condition_colors.json";
import shippedDyes from "../../../src/fluorostats/dyes.json";

export type Dyes = typeof shippedDyes;
export type BlankWords = typeof shippedBlankWords;
export type ConditionColors = typeof shippedColors;
export interface Vocabulary {
  dyes: Dyes;
  blank_words: BlankWords;
  condition_colors: ConditionColors;
}

let served: Vocabulary = { dyes: shippedDyes, blank_words: shippedBlankWords, condition_colors: shippedColors };

/** Take the vocabularies the server serves; one it does not serve (an older server) keeps the copy held. */
export function takeVocabulary(v: Partial<Vocabulary>): void {
  served = { ...served, ...v };
}

/** The vocabularies held now (the served ones, else the built-in copy). */
export const vocabulary = (): Vocabulary => served;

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
