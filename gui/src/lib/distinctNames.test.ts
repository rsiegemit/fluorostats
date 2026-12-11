import { describe, expect, it } from "vitest";
import { distinctNames } from "./distinctNames";

describe("names cut short to a width", () => {
  it("keep a short name whole", () => {
    expect(distinctNames(["s1", "sample 2"], 14)).toEqual(["s1", "sample 2"]);
  });

  it("keep the tail that tells long names apart, with an ellipsis in the middle", () => {
    const names = Array.from({ length: 7 }, (_, i) => `Gel 14D middle region ${i + 1}`);
    const short = distinctNames(names, 14);
    expect(short[0]).toBe("Gel…region 1");
    expect(new Set(short).size).toBe(7);
    for (const [i, s] of short.entries()) {
      expect(s.length).toBeLessThanOrEqual(14);
      expect(s.endsWith(`region ${i + 1}`)).toBe(true);
    }
  });

  it("take the shortest tail and as much of the head as fits, in whole words", () => {
    expect(distinctNames(["Hollow 14D new acquisition A", "Hollow 14D new acquisition B"], 14)).toEqual(["Hollow 14D…A", "Hollow 14D…B"]);
  });

  it("tell apart names that differ only near the start", () => {
    expect(distinctNames(["Gel 1 day region 3 z-stack", "Gel 7 day region 3 z-stack"], 14)).toEqual(["Gel 1 day…", "Gel 7 day…"]);
  });

  it("cut a name with no rival at a word, and two of the same name alike", () => {
    expect(distinctNames(["A very long condition name that keeps going"], 14)).toEqual(["A very long…"]);
    expect(distinctNames(["same long name here", "same long name here"], 10)).toEqual(["same long…", "same long…"]);
  });
});
