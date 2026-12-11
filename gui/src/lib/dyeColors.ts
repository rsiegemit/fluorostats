// The colour a channel is usually shown in, by the name the file gives it: src/fluorostats/dyes.json's
// `display` section, first match wins (transmitted light grey; far red before red, so "Cy5" or "640 nm" is
// never read as red; a dye's name before a colour word, so "SYTOX Green" is green).

import dyeTable from "../../../src/fluorostats/dyes.json";
import type { ChannelColor } from "@/app/store";

const DYE_COLORS: readonly (readonly [RegExp, ChannelColor])[] = dyeTable.display.colors.map(([color, patterns]) => [new RegExp((patterns as string[]).join("|"), "i"), color as ChannelColor] as const);

/** The colour the channel named `name` is usually shown in; null when the name says none. */
export const dyeColor = (name: string): ChannelColor | null => DYE_COLORS.find(([re]) => re.test(name))?.[1] ?? null;
