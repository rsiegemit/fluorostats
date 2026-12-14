// The name vocabularies come from the running package (`GET /api/vocabulary`), read at start-up with the catalog: an
// edit to the package's dyes.json, blank_words.json, units.json or measures.json reaches every rule without a rebuild.

import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { namesLive } from "@/features/experiment/liveDead";
import { SERIES } from "./color";
import { applyConditionTokens } from "./conditionTokens";
import { dyeColor } from "./dyeColors";
import { namesLiveDead } from "./liveDeadDyes";
import { metricInfo } from "./metrics";
import { isBlankName } from "./names";
import { quantitiesIn } from "./quantities";
import { SHIPPED, takeVocabulary } from "./vocabulary";

const served = (vocabulary: unknown) =>
  vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(url.startsWith("/api/vocabulary") ? vocabulary : []), { status: 200 })));

afterEach(() => {
  vi.unstubAllGlobals();
  takeVocabulary(SHIPPED);
});

describe("the package's vocabularies, as the server serves them", () => {
  it("uses the built-in copy until the server answers, then an edited package file's words everywhere", async () => {
    const read = () => [isBlankName("leerprobe 1.tif"), namesLive("MyLive 1"), namesLiveDead(["MyLive 1", "PI"]), dyeColor("MyLive 1"), quantitiesIn("2 fortnights")[0]?.kind, metricInfo("my_score").label];
    expect(read()).toEqual([false, false, false, null, "plain", "My score"]);
    const { dyes, blank_words: words, units, measures } = SHIPPED;
    const live = { ...dyes.live, dyes: [...dyes.live.dyes, "mylive"] };
    const display = { ...dyes.display, colors: [["green", ["mylive"]], ...dyes.display.colors] };
    const time = { ...units.time, units: { ...units.time.units, fortnights: 336 } };
    const myScore = { label: "Sample score", format: "number", help: "A lab's own measure." };
    vi.stubGlobal(
      "fetch",
      served({
        dyes: { ...dyes, live, display },
        blank_words: { ...words, blank: [...words.blank, "leerprobe"] },
        units: { ...units, time },
        measures: { ...measures, measures: { ...measures.measures, my_score: myScore } },
      }),
    );
    await api.analyses();
    expect(read()).toEqual([true, true, true, "green", "time", "Sample score"]);
  });

  it("draws the board in an edited package palette, the one the figures draw from", async () => {
    const root = document.documentElement;
    const token = SERIES[0]!.token;
    const colors = SHIPPED.condition_colors;
    expect(root.style.getPropertyValue(token)).toBe(colors.series[0]);
    vi.stubGlobal("fetch", served({ ...SHIPPED, condition_colors: { ...colors, series: ["#123456", ...colors.series.slice(1)] } }));
    await api.analyses();
    expect(root.style.getPropertyValue(token)).toBe("#123456");
    takeVocabulary(SHIPPED);
    applyConditionTokens(root);
  });

  it("keeps the built-in copy when the server serves none", async () => {
    vi.stubGlobal("fetch", served({}));
    await api.analyses();
    expect([isBlankName("blank 1.tif"), namesLive("Calcein AM")]).toEqual([true, true]);
  });
});
