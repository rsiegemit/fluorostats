import { describe, expect, it } from "vitest";
import { labelBox, placeMeans, type Box, type MeanColumn } from "./meanLabels";

const PX = 11;
const R = 4.6;
const BOUNDS = { left: 0, right: 1000, top: 0, bottom: 400 };

const column = (cx: number, mean: number, dots: number[], text = "3052", half = 12): MeanColumn => ({ cx, half, y: mean, text, dots: dots.map((y, i) => ({ x: cx + (i % 2 ? -5 : 5), y })) });

const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const dotBox = (d: { x: number; y: number }): Box => ({ left: d.x - R, right: d.x + R, top: d.y - R, bottom: d.y + R });
const barBox = (c: MeanColumn): Box => ({ left: c.cx - c.half, right: c.cx + c.half, top: c.y! - 1, bottom: c.y! + 1 });

/** Every drawn label clear of every dot, every bar and every other label, and inside the bounds. */
function expectClear(cols: MeanColumn[], placed: ReturnType<typeof placeMeans>) {
  const boxes = placed.map((p, i) => (p ? labelBox(p, cols[i]!.text!, PX) : null));
  boxes.forEach((b, i) => {
    if (!b) return;
    expect(b.left).toBeGreaterThanOrEqual(BOUNDS.left);
    expect(b.right).toBeLessThanOrEqual(BOUNDS.right);
    expect(b.top).toBeGreaterThanOrEqual(BOUNDS.top);
    expect(b.bottom).toBeLessThanOrEqual(BOUNDS.bottom);
    for (const c of cols) {
      for (const d of c.dots) expect(meets(b, dotBox(d)), `label ${i} on a dot`).toBe(false);
      if (c.y !== null) expect(meets(b, barBox(c)), `label ${i} on a bar`).toBe(false);
    }
    boxes.forEach((o, j) => {
      if (o && j !== i) expect(meets(b, o), `labels ${i} and ${j}`).toBe(false);
    });
  });
}

describe("a mean's value beside its bar", () => {
  it("goes to the right of the bar in a wide column", () => {
    const cols = [column(100, 200, [180, 220]), column(300, 200, [190, 210])];
    const placed = placeMeans(cols, PX, BOUNDS);
    expect(placed.map((p) => p?.at)).toEqual(["right", "right"]);
    expectClear(cols, placed);
  });

  it("moves above or below when the next column's dots are beside it, never onto a dot", () => {
    // twelve narrow columns, every mean among its own dots, as conditions_12 draws them
    const cols = Array.from({ length: 12 }, (_, i) => column(40 + i * 36, 200 + (i % 3) * 4, [200 + (i % 3) * 4 - 2, 200 + (i % 3) * 4 + 3, 260, 140], i === 6 || i === 7 ? "3052" : "11.8", 10));
    const placed = placeMeans(cols, PX, BOUNDS);
    expect(placed.every((p) => p !== null)).toBe(true);
    expect(placed.some((p) => p!.at !== "right")).toBe(true);
    expectClear(cols, placed);
  });

  it("is left out, for the tooltip to say, when nowhere near the bar is clear", () => {
    // dots packed above and below the bar, a neighbour close on both sides
    const packed = (cx: number) => column(cx, 200, [170, 178, 186, 194, 206, 214, 222, 230], "148,567", 8);
    const cols = [packed(20), packed(40), packed(60)];
    const placed = placeMeans(cols, PX, BOUNDS);
    expect(placed[1]).toBeNull();
    expectClear(cols, placed);
  });

  it("is not written for a column without a mean, whose dots still keep the others clear", () => {
    const cols = [column(100, 200, [200, 205]), { ...column(126, 200, [200]), y: null, text: null }];
    const placed = placeMeans(cols, PX, BOUNDS);
    expect(placed[1]).toBeNull();
    expect(placed[0]!.at).not.toBe("right");
    expectClear(cols, placed);
  });

  it("stays inside the chart", () => {
    const cols = [column(990, 5, [3, 8], "9999")];
    const placed = placeMeans(cols, PX, BOUNDS);
    expectClear(cols, placed);
  });
});

describe("the lead's conditions keep their values (r9 injection A4)", () => {
  it("writes the highest mean's value even when every place near it meets a dot", () => {
    // a dot sits on every candidate place round the first column's bar
    const crowd = [];
    for (let dy = -60; dy <= 60; dy += 4) for (let dx = -40; dx <= 40; dx += 4) crowd.push({ x: 100 + dx, y: 100 + dy });
    const cols = [
      { cx: 100, half: 10, y: 100, text: "2,468,489", dots: crowd },
      { cx: 200, half: 10, y: 150, text: "12", dots: [] },
    ];
    const bounds = { left: 0, right: 400, top: 0, bottom: 300 };
    // past the column's widest dot, never on one (r10 injection L14)
    expect(placeMeans(cols, 11, bounds)[0]).toMatchObject({ at: "right", anchor: "start" });
    expect(placeMeans(cols, 11, bounds)[0]!.x).toBeGreaterThan(140 + 4.6);
    expect(placeMeans(cols, 11, bounds, [0, 1])[0]).not.toBeNull();
    // with no room past the dots either, a value that need not be written is left out
    expect(placeMeans(cols, 11, { ...bounds, right: 150 })[0]).toBeNull();
  });
});
