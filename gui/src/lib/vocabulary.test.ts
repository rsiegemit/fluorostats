// The name vocabularies come from the running package (`GET /api/vocabulary`), read at start-up with the catalog: an
// edit to the package's dyes.json or blank_words.json reaches every rule without a rebuild.

import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { namesLive } from "@/features/experiment/liveDead";
import shippedBlankWords from "../../../src/fluorostats/blank_words.json";
import shippedDyes from "../../../src/fluorostats/dyes.json";
import { dyeColor } from "./dyeColors";
import { namesLiveDead } from "./liveDeadDyes";
import { isBlankName } from "./names";
import { takeVocabulary } from "./vocabulary";

const served = (vocabulary: unknown) =>
  vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(url.startsWith("/api/vocabulary") ? vocabulary : []), { status: 200 })));

afterEach(() => {
  vi.unstubAllGlobals();
  takeVocabulary({ dyes: shippedDyes, blank_words: shippedBlankWords });
});

describe("the package's vocabularies, as the server serves them", () => {
  it("uses the built-in copy until the server answers, then an edited package file's words everywhere", async () => {
    expect([isBlankName("leerprobe 1.tif"), namesLive("MyLive 1"), namesLiveDead(["MyLive 1", "PI"]), dyeColor("MyLive 1")]).toEqual([false, false, false, null]);
    const dyes = { ...shippedDyes, live: { ...shippedDyes.live, dyes: [...shippedDyes.live.dyes, "mylive"] } };
    const display = { ...dyes.display, colors: [["green", ["mylive"]], ...dyes.display.colors] };
    const blankWords = { ...shippedBlankWords, blank: [...shippedBlankWords.blank, "leerprobe"] };
    vi.stubGlobal("fetch", served({ dyes: { ...dyes, display }, blank_words: blankWords }));
    await api.analyses();
    expect([isBlankName("leerprobe 1.tif"), namesLive("MyLive 1"), namesLiveDead(["MyLive 1", "PI"]), dyeColor("MyLive 1")]).toEqual([true, true, true, "green"]);
  });

  it("keeps the built-in copy when the server serves none", async () => {
    vi.stubGlobal("fetch", served({}));
    await api.analyses();
    expect([isBlankName("blank 1.tif"), namesLive("Calcein AM")]).toEqual([true, true]);
  });
});
