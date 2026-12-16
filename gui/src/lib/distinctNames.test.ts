import { describe, expect, it } from "vitest";
import { distinctNames, fitNames, middleTruncate } from "./distinctNames";

describe("one name cut in the middle at a word", () => {
  it("leave a name that fits", () => {
    expect(middleTruncate("deep2 (1)", 12, 4)).toBe("deep2 (1)");
  });

  it("keep the count whole and cut at word breaks", () => {
    expect(middleTruncate("final_0000_region_12 (3)", 16, 4)).toBe("final…12 (3)");
    expect(middleTruncate("Hollow tube 14 days region three", 20)).toBe("Hollow tube…three");
  });

  it("never start the end in the middle of a word, whatever is left of the word before it (r29 R29-3)", () => {
    // was "Assay r29…old Li (fainter structures)": "old" is the end of "threshold"
    expect(middleTruncate("Assay r29 main · Signal threshold Li (fainter structures)", 42, 20)).toBe("Assay r29…Li (fainter structures)");
    expect(middleTruncate("Gel 14D middle region 3", 14)).toBe("Gel 14D…3");
  });

  it("never pass the width and use exactly one ellipsis, for long, unicode and numeric names", () => {
    for (const name of ["Ωμέγα_δείγμα_πολύ_μεγάλο_ένα (12)", "000123456789012345678 (2)", "a".repeat(60), "x (9)"]) {
      for (const max of [3, 6, 10, 18, 30]) {
        const cut = middleTruncate(name, max, 4);
        expect(cut.length).toBeLessThanOrEqual(Math.max(max, name.length <= max ? name.length : max));
        if (cut !== name) expect(cut.split("…").length).toBe(2);
      }
    }
  });

  it("keep siblings apart by their tails", () => {
    expect(middleTruncate("deep stack in the gel 1", 14)).not.toBe(middleTruncate("deep stack in the gel 2", 14));
  });
});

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

describe("names fitted to a measured width", () => {
  // a stand-in measure: wide letters (W, M) take twice the room of the others
  const px = (s: string) => [...s].reduce((a, ch) => a + (/[WM]/.test(ch) ? 2 : 1), 0);
  it("cut to the most characters at which every caption fits, so a box never cuts one again", () => {
    const names = ["WWWWWW region 1", "WWWWWW region 2", "short"];
    const out = fitNames(names, 20, (s) => px(s) <= 10);
    expect(out.every((s) => px(s) <= 10)).toBe(true);
    expect(new Set(out).size).toBe(3);
    expect(out[2]).toBe("short");
    expect(fitNames(["ab", "cd"], 20, () => true)).toEqual(["ab", "cd"]);
    // nothing fits: cut to 3 characters, never below
    expect(fitNames(["abcdef"], 20, () => false)).toEqual(distinctNames(["abcdef"], 3));
  });
});
