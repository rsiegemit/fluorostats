import { describe, expect, it } from "vitest";
import { countCaption, ellipsis, nameLayout, shortNames } from "./labelLayout";
import { startWidth, widerFigure } from "./figure";

const NINE = ["Basic 1D", "Basic 7D", "Basic 14D", "Mixgel 1D", "Mixgel 7D", "Mixgel 14D", "Z-stacks µ 14D", "immuno 14D (100%)", "14 Days middle regions – new acquisition, 10 % w/v Basic at 37 °C on µ-slide"];

describe("condition names under their columns", () => {
  it("cut two long names that share their start so they still read apart (OOD very_long)", () => {
    const stem = "x".repeat(130);
    const [a, b] = [`${stem} sample from the left gel, day 7`, `${stem} sample from the right gel, day 14`];
    expect(ellipsis(a, 30)).not.toBe(ellipsis(b, 30));
    expect(ellipsis(a, 30).length).toBeLessThanOrEqual(30);
    expect(ellipsis("short", 30)).toBe("short");
  });
  it("cut a name between its words, never inside one (r13 aes A12)", () => {
    const name = "Primary human dermal fibroblasts passage 3 with vehicle";
    for (const chars of [12, 16, 20, 26, 34]) {
      const cut = ellipsis(name, chars);
      expect(cut.length).toBeLessThanOrEqual(chars);
      const [head, tail] = cut.split("…") as [string, string];
      expect(name.startsWith(head) && /^\S+( \S+)*$/.test(head)).toBe(true);
      expect(name.split(" ")).toEqual(expect.arrayContaining(head.split(" ")));
      if (tail) expect(name.endsWith(` ${tail}`)).toBe(true);
    }
    expect(ellipsis("passage 3 with vehicle", 14)).toBe("passage 3…");
    // a short first word whole, never "human d…icle"
    expect(ellipsis("human dermal fibroblasts passage 3 with vehicle", 12)).toBe("human…");
    // one word longer than the room is still cut in its middle
    expect(ellipsis("x".repeat(40), 10)).toMatch(/^x+…x+$/);
  });
  it("drop the start every name shares before cutting, so long sibling names never cut to the same text (11+ conditions)", () => {
    const names = ["Basic", "Mixgel", "Basic 14D immuno middle", "Mixgel 14D immuno middle"].map((n) => `_immuno_14D › ${n}`);
    const short = shortNames(names, 18);
    expect(new Set(short).size).toBe(names.length);
    expect(short[0]).toBe("Basic");
    for (const s of short) expect(s.length).toBeLessThanOrEqual(18);
    expect(short[2]).toMatch(/^Basic/);
    expect(short[3]).toMatch(/^Mixgel/);
    // names that fit are drawn whole, their shared start kept
    expect(shortNames(["Day 1", "Day 5"], 18)).toEqual(["Day 1", "Day 5"]);
    // right-to-left and other scripts are cut the same way
    const rtl = ["تجربة طويلة جدا › عينة أولى من الجل", "تجربة طويلة جدا › عينة ثانية من الجل"];
    expect(new Set(shortNames(rtl, 16)).size).toBe(2);
  });
  it("tell thirty long names apart when angled", () => {
    const names = Array.from({ length: 30 }, (_, i) => `Experiment series A › Condition number ${i + 1} at 37 °C`);
    const l = nameLayout(names, 20, 12);
    expect(l.mode).toBe("angled");
    expect(new Set(l.lines.map((x) => x[0])).size).toBe(30);
  });
  it("stay on one line when every name fits", () => {
    expect(nameLayout(["Basic", "Mixgel"], 200, 12)).toEqual({ mode: "flat", lines: [["Basic"], ["Mixgel"]], cut: false, depth: 0 });
  });
  it("wrap to two lines between words when a column is narrow, and never overlap the next", () => {
    const l = nameLayout(["Basic 14D middle", "Mixgel 7D"], 80, 12);
    expect(l.mode).toBe("wrap");
    expect(l.lines[0]).toEqual(["Basic 14D", "middle"]);
    expect(l.depth).toBe(1);
    for (const line of l.lines.flat()) expect(line.length * 0.58 * 12).toBeLessThanOrEqual(80);
  });
  it("keep what tells long names apart, the control's too, when they share a long start (r15 ood N20)", () => {
    const pre = "Treatment with compound XYZ-1234 at 10 µM for 24 h in serum-free medium";
    const names = [`${pre} — vehicle`, `${pre} — batch A`, `${pre} — batch B`];
    const l = nameLayout(names, 150, 12);
    expect(l.cut).toBe(true);
    expect(l.lines.map((x) => x.join(" "))).toEqual(["vehicle", "batch A", "batch B"]);
  });
  it("lean and cut a long unicode name, its whole text kept for its tooltip", () => {
    const l = nameLayout(NINE, 40, 12);
    expect(l.mode).toBe("angled");
    expect(l.cut).toBe(true);
    expect(l.lines[8]![0]!).toMatch(/.…./); // cut in its middle, its end kept
    expect(l.lines[7]).toEqual(["immuno 14D (100%)"]);
    expect(l.depth).toBeGreaterThan(0);
  });
  it("angle when a column's count does not fit under it, however short the names", () => {
    expect(nameLayout(["A", "B"], 40, 12, [["2 samples"], ["2 samples"]], 11).mode).toBe("angled");
    expect(nameLayout(["A", "B"], 200, 12, [["2 samples"], ["4 of 5 samples", "1 no value"]], 11).mode).toBe("flat");
  });
  it("say every count once, in a column's words, when the names are angled", () => {
    const g = (n: number, nPrimary = n, nAux = 0, short = 0) => ({ n, nPrimary, nAux, short });
    expect(countCaption([g(2), g(2), g(2)])).toBe("2 samples in each condition");
    expect(countCaption([g(3)])).toBe("3 samples");
    expect(countCaption([g(1)])).toBe("1 sample");
    expect(countCaption([g(1, 4), g(3), g(2, 2, 1)])).toBe("1–3 samples per condition · 3 no value · +1 extra");
    expect(countCaption([g(2, 3), g(2, 2, 0, 2)], "no accepted fit")).toBe("2 samples in each condition · 1 no accepted fit · 2 extra stop short");
  });
});

describe("the exported figure's width", () => {
  it("starts wider for many conditions and suggests a wider one only while the drawn names are cut (r9 S28)", () => {
    expect([startWidth(4), startWidth(7), startWidth(9)]).toEqual(["one", "wide", "two"]);
    // whether the names are cut is the laid-out chart's answer at each width, never an estimate of its own
    expect(widerFigure({ width: "one" }, () => false)).toBeNull();
    expect(widerFigure({ width: "one" }, (w) => w === "one")).toEqual({ width: "wide", label: "1.5 columns, 114 mm" });
    expect(widerFigure({ width: "one" }, (w) => w !== "two")).toEqual({ width: "two", label: "Two columns, 174 mm" });
    // cut at every width: no wider figure would help, so none is offered
    expect(widerFigure({ width: "wide" }, () => true)).toBeNull();
    expect(widerFigure({ width: "two" }, () => true)).toBeNull();
  });
});

describe("the counts line of a chart with censored values", () => {
  it("counts values beyond the stack apart from rejected fits (r8 walk-5 H1)", () => {
    const g = (n: number, nPrimary: number, censoredAbove = 0) => ({ n, nPrimary, nAux: 0, censoredAbove });
    expect(countCaption([g(4, 7, 0), g(6, 6), g(0, 6, 6), g(0, 7, 7)], "no accepted fit")).toBe(
      "0–6 samples per condition · 13 beyond the stack · 3 no accepted fit",
    );
  });
});
