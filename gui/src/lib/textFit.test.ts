import { describe, expect, it } from "vitest";
import { canvasFont, fitMiddle, fitWords, wordFitWidth } from "./textFit";

describe("canvasFont", () => {
  it("builds the font from its longhands, as WebKit leaves the `font` shorthand empty (r13 walk-3 H1)", () => {
    const webkit = { font: "", fontStyle: "normal", fontWeight: "400", fontSize: "13px", fontFamily: "-apple-system, system-ui" };
    expect(canvasFont(webkit)).toBe("normal 400 13px -apple-system, system-ui");
  });

  it("skips a longhand the engine leaves empty", () => {
    expect(canvasFont({ fontStyle: "", fontWeight: "600", fontSize: "12px", fontFamily: "serif" })).toBe("600 12px serif");
  });
});

describe("fitMiddle", () => {
  // one character is one unit wide
  const within = (n: number) => (text: string) => text.length <= n;

  it("returns a title that fits unchanged", () => {
    expect(fitMiddle("Run A · Sensitivity 1.3", 7, within(40))).toBe("Run A · Sensitivity 1.3");
  });

  it("keeps the tail that tells two sweep runs apart when the width is short", () => {
    const a = fitMiddle("Experiment main run · Sensitivity 0.7", 18, within(26));
    const b = fitMiddle("Experiment main run · Sensitivity 1.3", 18, within(26));
    expect(a.endsWith("Sensitivity 0.7")).toBe(true);
    expect(b.endsWith("Sensitivity 1.3")).toBe(true);
    expect(a).not.toBe(b);
    expect(a.length).toBeLessThanOrEqual(26);
  });

  it("falls back to an ellipsis and the tail when nothing else fits", () => {
    expect(fitMiddle("Long name · Value 2", 9, within(1))).toBe("…Value 2");
  });
});

describe("fitWords", () => {
  // one character is one unit wide
  const within = (n: number) => (text: string) => text.length <= n;

  it("returns text that fits unchanged", () => {
    expect(fitWords("Hydrogel permability — Dye penetration", within(40))).toBe("Hydrogel permability — Dye penetration");
  });

  it("cuts after the last whole word that fits, with its ellipsis counted", () => {
    expect(fitWords("Hydrogel permability — Dye penetration", within(21))).toBe("Hydrogel permability…");
    expect(fitWords("Hydrogel permability — Dye penetration", within(25))).toBe("Hydrogel permability…");
    expect(fitWords("Hydrogel permability — Dye penetration", within(30))).toBe("Hydrogel permability — Dye…");
  });

  it("is the first word, for the stylesheet's ellipsis to cut further, where not even it fits", () => {
    expect(fitWords("Hydrogel permability", within(4))).toBe("Hydrogel…");
  });
});

describe("wordFitWidth", () => {
  // one character is one unit wide
  const chars = (text: string) => text.length;

  it("is nothing where the text fits: its box is its own", () => {
    expect(wordFitWidth("Hydrogel permability", 40, chars)).toBeNull();
  });

  it("is the width of the cut after a whole word, a hair over, so the stylesheet's ellipsis falls there", () => {
    // "Hydrogel permability…" is 21 wide
    expect(wordFitWidth("Hydrogel permability — Dye penetration", 25, chars)).toBe(23);
    // a narrower row cuts at the next word before, a wider one after: the same words for every row of a sweep that has them
    expect(wordFitWidth("Hydrogel permability — Dye penetration", 22, chars)).toBe(23);
    expect(wordFitWidth("Hydrogel permability — Dye penetration", 30, chars)).toBe(29);
  });
});
