// The colour a channel is usually shown in, by the name the file gives it: the package's dyes.json (as served):
// `display` section, first match wins (transmitted light grey; far red before red, so "Cy5" or "640 nm" is
// never read as red; a dye's name before a colour word, so "SYTOX Green" is green).

import type { ChannelColor } from "./color";
import { fromVocabulary } from "./vocabulary";

const dyeColors = fromVocabulary(({ dyes }): readonly (readonly [RegExp, ChannelColor])[] =>
  dyes.display.colors.map(([color, patterns]) => [new RegExp((patterns as string[]).join("|"), "i"), color as ChannelColor] as const),
);

/** The colour the channel named `name` is usually shown in; null when the name says none. */
export const dyeColor = (name: string): ChannelColor | null => dyeColors().find(([re]) => re.test(name))?.[1] ?? null;
