import { describe, expect, it } from "vitest";
import { blanksImagedLike, blanksNamedFor, blanksReaching, imagedLike, materialWords, rankBlanks, usualImaging } from "./blankMatch";

const im = (slices: number, side: number) => ({ slices, yx: [side, side] as const });

describe("matching blanks to stacks", () => {
  it("reads a material from words and a leading number, never a replicate number", () => {
    expect(materialWords("Lab Gel no fluoro (5)")).toEqual(["lab", "gel"]);
    expect(materialWords("2 no fluoro 30")).toEqual(["#2"]);
    expect(materialWords("1_3 deep2")).toEqual(["#1", "deep"]);
    expect(materialWords("4h_1")).toEqual([]);
    expect(materialWords("blank")).toEqual([]);
  });

  it("gives a name the blanks that name its material, or all of them when none does", () => {
    const blanks = ["/d/Lab Gel no fluo.oib", "/d/Hydrogel no fluo.oib"];
    expect(blanksNamedFor(["Hydrogel Dextran deep (1)"], blanks)).toEqual(["/d/Hydrogel no fluo.oib"]);
    expect(blanksNamedFor(["12 h"], blanks)).toEqual(blanks);
    expect(blanksNamedFor(["1"], ["/d/1 no fluo.oib", "/d/2 no fluoro 30.oib"])).toEqual(["/d/1 no fluo.oib"]);
  });

  it("counts a few slices more or less as imaged alike, never another field", () => {
    expect(imagedLike(im(105, 512), im(100, 512))).toBe(true);
    expect(imagedLike(im(55, 1024), im(30, 1024))).toBe(false);
    expect(imagedLike(im(100, 1024), im(100, 512))).toBe(false);
    expect(usualImaging([im(30, 1024), im(31, 1024), im(100, 512)])).toEqual(im(31, 1024));
    expect(usualImaging([])).toBeNull();
  });

  it("keeps the blanks imaged like most stacks only when that sets some aside", () => {
    const blanks = [
      { path: "a", ...im(55, 1024) },
      { path: "b", ...im(30, 1024) },
      { path: "c", ...im(100, 512) },
    ];
    expect(blanksImagedLike([im(30, 1024), im(30, 1024), im(100, 512)], blanks)?.map((b) => b.path)).toEqual(["b"]);
    expect(blanksImagedLike([im(12, 800)], blanks)).toBeNull();
    expect(blanksImagedLike([im(30, 1024)], [blanks[0]!])).toBeNull();
    expect(blanksImagedLike([im(100, 512)], [{ path: "x", ...im(100, 512) }, { path: "y", ...im(101, 512) }])).toBeNull();
  });

  it("keeps the blanks that reach the deepest stack, else the deepest blanks, whatever their field", () => {
    const blanks = [
      { path: "short", ...im(30, 1024) },
      { path: "deep", ...im(100, 512) },
      { path: "deep2", ...im(98, 1024) },
    ];
    // a 100-slice stack among 30-slice ones: the blanks that cover it, not the usual 30-slice one
    expect(blanksReaching([im(30, 1024), im(30, 1024), im(100, 1024)], blanks)?.map((b) => b.path)).toEqual(["deep", "deep2"]);
    // stacks deeper than every blank: the deepest blanks, the others' average would be cut to the shortest
    expect(blanksReaching([im(200, 1024)], blanks)?.map((b) => b.path)).toEqual(["deep", "deep2"]);
    expect(blanksReaching([im(200, 1024)], [blanks[0]!, { path: "mid", ...im(60, 1024) }])?.map((b) => b.path)).toEqual(["mid"]);
    // every blank reaches: all kept (null), as when there is one blank or no stack read
    expect(blanksReaching([im(20, 1024)], blanks)).toBeNull();
    expect(blanksReaching([im(200, 1024)], [blanks[0]!])).toBeNull();
    expect(blanksReaching([], blanks)).toBeNull();
  });

  it("ranks blanks for a stack: its material, then its field, then its slice count", () => {
    const blanks = [
      { path: "/d/1 no fluo2 30st.oib", imaging: im(30, 1024) },
      { path: "/d/1 no fluo.oib", imaging: im(55, 1024) },
      { path: "/d/1 no fluo2.oib", imaging: im(100, 512) },
      { path: "/d/2 no fluoro 100.oib", imaging: im(100, 512) },
    ];
    const order = (stack: string, imaging: ReturnType<typeof im> | null) => rankBlanks(stack, imaging, blanks).map((b) => b.path.slice(3));
    expect(order("/d/1_3 deep.oib", im(100, 512))).toEqual(["1 no fluo2.oib", "1 no fluo.oib", "1 no fluo2 30st.oib", "2 no fluoro 100.oib"]);
    expect(order("/d/1_1.oib", null)).toEqual(["1 no fluo2 30st.oib", "1 no fluo.oib", "1 no fluo2.oib", "2 no fluoro 100.oib"]);
  });
});
