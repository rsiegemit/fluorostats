import { describe, expect, it } from "vitest";
import { pairsInOrder } from "./FigureSheet";

describe("the figure's Pair marked list (r13 paper N15)", () => {
  it("lists the pairs in the conditions' order, never by their q", () => {
    const order = ["4 h", "12 h", "24 h", "72 h"];
    const tests = [
      { a: "24 h", b: "4 h" },
      { a: "72 h", b: "4 h" },
      { a: "72 h", b: "12 h" },
      { a: "72 h", b: "24 h" },
      { a: "24 h", b: "12 h" },
      { a: "12 h", b: "4 h" },
    ];
    expect(pairsInOrder(tests, order).map((t) => `${t.a} with ${t.b}`)).toEqual(["12 h with 4 h", "24 h with 4 h", "72 h with 4 h", "24 h with 12 h", "72 h with 12 h", "72 h with 24 h"]);
  });
});
