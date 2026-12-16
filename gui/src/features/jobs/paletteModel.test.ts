import { SCORE, fuzzyMatch, groupRanked, highlight, rank, step, type PaletteItem, wordsMatch } from "./paletteModel";
import { readRecent, withRecent, writeRecent } from "@/lib/recent";

describe("fuzzyMatch", () => {
  it("scores from the named weights alone", () => {
    const s = SCORE.substring;
    expect(fuzzyMatch("rec", "Recent")!.score).toBe(s.base + 3 * s.perChar + s.wordStart);
    expect(fuzzyMatch("cen", "Recent")!.score).toBe(s.base + 3 * s.perChar - 2);
    const sc = SCORE.scattered;
    // "rr" in "Recent runs": two word starts, a gap of six, so initials
    expect(fuzzyMatch("rr", "Recent runs")!.score).toBe(2 * (sc.perChar + sc.wordStart) - sc.gapCap * sc.gapPenalty + sc.initials);
  });
  it("matches subsequences in order and rejects the rest", () => {
    expect(fuzzyMatch("gtr", "Go to Results")).not.toBeNull();
    expect(fuzzyMatch("rtg", "Go to Results")).toBeNull();
    expect(fuzzyMatch("xyz", "Explore")).toBeNull();
  });

  it("ignores case and spaces; an empty query matches everything", () => {
    expect(fuzzyMatch("GO TO", "go to explore")).not.toBeNull();
    expect(fuzzyMatch("  ", "anything")).toEqual({ score: 0, indices: [] });
  });

  it("returns the matched indices for highlighting", () => {
    expect(fuzzyMatch("res", "Go to Results")?.indices).toEqual([6, 7, 8]);
    expect(fuzzyMatch("gr", "Go to Results")?.indices).toEqual([0, 6]);
  });

  it("prefers word starts over letters mid-word", () => {
    // "dp" should take the D of "dextran" and the P of "penetration".
    expect(fuzzyMatch("dp", "Dextran penetration")?.indices).toEqual([0, 8]);
  });

  it("still matches when the word-start choice would strand later letters", () => {
    expect(fuzzyMatch("ab", "xa ab")).not.toBeNull();
    expect(fuzzyMatch("aab", "a abx")?.indices).toEqual([0, 2, 3]);
  });

  it("starts each scattered run of letters at a word, never mid-word, so a word typed is not found strewn through a title", () => {
    expect(fuzzyMatch("gel", "Go to Explore")).toBeNull();
    expect(fuzzyMatch("plan", "Hydrogel permeability day 3")).toBeNull();
    expect(fuzzyMatch("dark", "Gel A day 3 region left")).toBeNull();
    expect(fuzzyMatch("plsa", "Plan sample size")?.indices).toEqual([0, 1, 5, 6]);
    // a run that carries on inside a word is still a match
    expect(fuzzyMatch("gtres", "Go to Results")).not.toBeNull();
  });

  it("scores substrings, word starts and early matches higher", () => {
    const score = (q: string, t: string) => fuzzyMatch(q, t)!.score;
    expect(fuzzyMatch("res", "Go to Experiment and see")).toBeNull(); // r, e, s strewn inside words
    expect(score("exp", "Explore")).toBeGreaterThan(score("exp", "Go to Experiment"));
    expect(score("rr", "Recent runs")).toBeGreaterThan(score("rr", "Error"));
  });
});

const items: PaletteItem[] = [
  { id: "1", group: "Go to", title: "Go to Explore" },
  { id: "2", group: "Go to", title: "Go to Results" },
  { id: "3", group: "Recent stacks", title: "dextran 1.oib", detail: "/data/Glass" },
  { id: "4", group: "Recent runs", title: "Agar dextran", keywords: "Finished" },
];

describe("rank and group", () => {
  it("keeps the given order without a query", () => {
    expect(rank(items, "").map((r) => r.item.id)).toEqual(["1", "2", "3", "4"]);
  });

  it("ranks title matches above detail and keyword matches", () => {
    const ids = rank(items, "glass").map((r) => r.item.id);
    expect(ids).toEqual(["3"]); // only its folder says Glass
    expect(rank(items, "glass")[0]!.match.indices).toEqual([]); // nothing to highlight in the title
    expect(rank(items, "dex").map((r) => r.item.id)).toEqual(["3", "4"]);
    expect(rank(items, "finished").map((r) => r.item.id)).toEqual(["4"]);
  });

  it("finds hidden words by the starts of their words, never by letters scattered through them", () => {
    const depth: PaletteItem = { id: "d", group: "Analyses", title: "Dye penetration with depth", keywords: "Penetration constant λ lambda um volume_fraction" };
    expect(rank([depth], "lambda").map((r) => r.item.id)).toEqual(["d"]);
    expect(rank([depth], "volume fraction").map((r) => r.item.id)).toEqual(["d"]);
    expect(rank([depth], "settings")).toEqual([]); // s…e…t… scattered through the words is not a match
    expect(wordsMatch("", "anything")).toEqual({ score: 0, indices: [] });
  });

  it("once a name matches, finds hidden words only whole: no analysis for 'plan' because its help says 'planes'", () => {
    const plan: PaletteItem = { id: "p", group: "Actions", title: "Plan sample size…" };
    const cov: PaletteItem = { id: "c", group: "Analyses", title: "2D coverage", keywords: "single planes coverage" };
    const ld: PaletteItem = { id: "v", group: "Analyses", title: "Live/Dead viability", keywords: "compare live and dead" };
    expect(rank([plan, cov], "plan").map((r) => r.item.id)).toEqual(["p"]);
    expect(rank([cov], "plan").map((r) => r.item.id)).toEqual(["c"]); // no name matches: a word's start is enough
    expect(rank([plan, ld], "compare").map((r) => r.item.id)).toEqual(["v"]); // a whole word still counts
    expect(wordsMatch("plan", "planes", true)).toBeNull();
  });

  it("groups ranked items, capping each group", () => {
    const many: PaletteItem[] = Array.from({ length: 9 }, (_, i) => ({ id: String(i), group: "Recent stacks", title: `stack ${i}` }));
    expect(groupRanked(rank(many, ""), "")[0]!.entries).toHaveLength(5);
    expect(groupRanked(rank(many, "stack"), "stack")[0]!.entries).toHaveLength(8);
    // how many the group holds in all, so the list can say "8 of 9"
    expect(groupRanked(rank(many, "stack"), "stack")[0]!.total).toBe(9);
    const groups = groupRanked(rank(items, "res"), "res");
    expect(groups.map((g) => g.name)).toEqual(["Go to"]);
  });
});

describe("highlight", () => {
  it("splits text into plain and matched runs", () => {
    expect(highlight("Results", [0, 1, 2])).toEqual([
      { text: "Res", hit: true },
      { text: "ults", hit: false },
    ]);
    expect(highlight("ab", [])).toEqual([{ text: "ab", hit: false }]);
  });
});

describe("step", () => {
  it("wraps around in both directions", () => {
    expect(step(0, -1, 3)).toBe(2);
    expect(step(2, 1, 3)).toBe(0);
    expect(step(1, 1, 3)).toBe(2);
    expect(step(0, 1, 0)).toBe(-1);
  });
});

describe("recent stacks", () => {
  it("moves a path to the front, without duplicates, capped", () => {
    expect(withRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(withRecent(["a", "b"], "c", 2)).toEqual(["c", "a"]);
  });

  it("round-trips through storage and survives bad or blocked storage", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    writeRecent(storage, ["/a.oib"]);
    expect(readRecent(storage)).toEqual(["/a.oib"]);

    store.set("fluorostats.recentStacks", "{not json");
    expect(readRecent(storage)).toEqual([]);
    store.set("fluorostats.recentStacks", JSON.stringify(["/ok", 3, null]));
    expect(readRecent(storage)).toEqual(["/ok"]);

    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
    };
    expect(readRecent(blocked)).toEqual([]);
    expect(() => writeRecent(blocked, ["/a"])).not.toThrow();
    expect(readRecent(undefined)).toEqual([]);
  });
});
