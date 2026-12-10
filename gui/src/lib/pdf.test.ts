import { describe, expect, it } from "vitest";
import { buildPdf, circleOps, parseColor, pathOps, pdfBytes, pdfString, textRuns, type Mark } from "./pdf";

const ID: Mark["m"] = [1, 0, 0, 1, 0, 0];

describe("a drawing's colours", () => {
  it("read as computed, with their opacity; none or fully clear draws nothing", () => {
    expect(parseColor("rgb(26, 25, 23)")).toEqual({ r: 26, g: 25, b: 23, a: 1 });
    expect(parseColor("rgba(255, 0, 10, 0.5)", 0.5)).toEqual({ r: 255, g: 0, b: 10, a: 0.25 });
    expect(parseColor("rgb(1 2 3 / 40%)")).toEqual({ r: 1, g: 2, b: 3, a: 0.4 });
    expect(parseColor("#3f6ab3")).toEqual({ r: 63, g: 106, b: 179, a: 1 });
    expect(parseColor("none")).toBeNull();
    expect(parseColor("rgba(0, 0, 0, 0)")).toBeNull();
    expect(parseColor("#3f6ab3", 0)).toBeNull();
  });
});

describe("a drawing's paths", () => {
  it("are absolute moves, lines and curves, whatever the SVG wrote", () => {
    expect(pathOps("M10 20V10H30V20")).toEqual([
      ["M", 10, 20],
      ["L", 10, 10],
      ["L", 30, 10],
      ["L", 30, 20],
    ]);
    expect(pathOps("m1,1 l2,0 v3 h-1 z")).toEqual([["M", 1, 1], ["L", 3, 1], ["L", 3, 4], ["L", 2, 4], ["Z"]]);
    // a quadratic raised to a cubic keeps its end; a smooth curve mirrors the last control point
    expect(pathOps("M0 0Q3 3 6 0")).toEqual([
      ["M", 0, 0],
      ["C", 2, 2, 4, 2, 6, 0],
    ]);
    expect(pathOps("M0 0C1 1 2 1 3 0S5 -1 6 0").at(-1)).toEqual(["C", 4, -1, 5, -1, 6, 0]);
    expect(pathOps("M0 0A5 5 0 0 1 10 0").at(-1)).toEqual(["L", 10, 0]);
  });
  it("draw a circle as four quarter curves through its four extremes", () => {
    const ops = circleOps(5, 5, 2);
    expect(ops[0]).toEqual(["M", 7, 5]);
    expect(ops.slice(1, 5).map((o) => o.slice(-2))).toEqual([
      [5, 7],
      [3, 5],
      [5, 3],
      [7, 5],
    ]);
  });
});

describe("a drawing's text", () => {
  it("is Helvetica, with Greek letters and signs from Symbol", () => {
    expect(textRuns("Penetration constant λ (µm)")).toEqual([
      { symbol: false, codes: [..."Penetration constant "].map((c) => c.charCodeAt(0)) },
      { symbol: true, codes: ["l".charCodeAt(0)] },
      { symbol: false, codes: [0x20, 0x28, 0xb5, 0x6d, 0x29] },
    ]);
    // a minus is Symbol's; an en dash and a thin space are Helvetica's
    expect(textRuns("−2").map((r) => r.symbol)).toEqual([true, false]);
    expect(textRuns("0–100 %")[0]!.codes).toEqual([0x30, 0x96, 0x31, 0x30, 0x30, 0x20, 0x25]);
    expect(textRuns("日")[0]!.codes).toEqual([0x3f]);
  });
  it("is escaped in a PDF string", () => {
    expect(pdfString([0x28, 0x61, 0x29, 0x5c, 0xb5])).toBe("(\\(a\\)\\\\\\265)");
  });
});

describe("a PDF of a drawing", () => {
  const marks: Mark[] = [
    { kind: "path", m: ID, ops: circleOps(10, 10, 3), fill: { r: 63, g: 106, b: 179, a: 1 }, stroke: null, width: 0, dash: [], cap: 0 },
    { kind: "path", m: ID, ops: pathOps("M0 50H100"), fill: null, stroke: { r: 0, g: 0, b: 0, a: 0.5 }, width: 1, dash: [2, 2], cap: 1 },
    { kind: "text", m: [0, -1, 1, 0, 14, 40], x: 2, y: 3, text: "Viability (%)", size: 9, bold: false, fill: { r: 26, g: 25, b: 23, a: 1 } },
  ];
  const pdf = buildPdf(marks, { width: 100, height: 60, scale: 0.5, background: { r: 255, g: 255, b: 255, a: 1 } });
  it("is one page of the printed size, y flipped to the drawing's", () => {
    expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdf).toContain("/MediaBox [0 0 50 30]");
    expect(pdf).toContain("0.5 0 0 -0.5 0 30 cm");
    expect(pdf).toContain("1 1 1 rg 0 0 100 60 re f");
  });
  it("fills, strokes and writes each mark in its own frame and opacity", () => {
    expect(pdf).toMatch(/\/GS0 gs 0\.247 0\.416 0\.702 rg\n13 10 m .* c h f Q/);
    expect(pdf).toMatch(/\/GS1 gs 0 0 0 RG 1 w 1 J \[2 2\] 0 d\n0 50 m 100 50 l S Q/);
    expect(pdf).toContain("q 0 -1 1 0 14 40 cm");
    expect(pdf).toContain("BT 1 0 0 -1 2 3 Tm");
    expect(pdf).toContain("/F1 9 Tf (Viability \\(%\\)) Tj");
    expect(pdf).toContain("/GS1 << /ca 0.5 /CA 0.5 >>");
  });
  it("has a cross-reference table that points at each object", () => {
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(7);
    offsets.forEach((o, k) => expect(pdf.slice(o, o + `${k + 1} 0 obj`.length)).toBe(`${k + 1} 0 obj`));
    const length = Number(/\/Length (\d+)/.exec(pdf)![1]);
    const start = pdf.indexOf("stream\n") + "stream\n".length;
    expect(pdf.slice(start + length, start + length + "\nendstream".length)).toBe("\nendstream");
    expect(pdfBytes(pdf)).toHaveLength(pdf.length);
  });
});
