import { fireEvent, render } from "@testing-library/react";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { BoardOrientation, COUNTS_SAID, JournalDots, namesCut, useBoardOrientation } from "./JournalDots";

const metric = { column: "density_per_mm3", label: "Structures per mm³", unit: "", format: "number", help: "" } as MetricSpec;
const group = (name: string, series: number, values: number[]): StripGroup => ({
  name,
  series,
  points: values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })) as StripGroup["points"],
  mean: values.reduce((a, b) => a + b, 0) / values.length,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
});
const groups = [group("Gel A", 0, [10, 12, 14]), group("Gel B 1%", 1, [400, 480, 520])];
const names = (c: HTMLElement) => [...c.querySelectorAll("text")].map((t) => t.textContent).filter((t) => t === "●Gel A" || t === "Gel A");

describe("the journal dot chart's condition names", () => {
  it("carry a colour dot on screen", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} />);
    expect(names(container)).toEqual(["●Gel A"]);
  });

  it("are plain on an exported figure, where the column's place says the condition", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} figure={{ axisTitle: "Structures per mm³", fontPx: 9 }} />);
    expect(names(container)).toEqual(["Gel A"]);
  });
});

describe("an exported figure", () => {
  const grid = (c: HTMLElement) => c.querySelectorAll("line[class*='grid']").length;
  it("draws no gridlines unless asked, as a journal prints", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} figure={{ axisTitle: "Structures per mm³", fontPx: 9 }} />);
    expect(grid(container)).toBe(0);
  });
  it("draws gridlines when asked", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} figure={{ axisTitle: "Structures per mm³", fontPx: 9, grid: true }} />);
    expect(grid(container)).toBeGreaterThan(1);
  });
});

describe("the journal dot chart by keyboard and screen reader", () => {
  it("is a group with one tab stop, its samples named without repeating the condition, the arrows moving between them", () => {
    const { container, getByRole } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} />);
    expect(getByRole("group", { name: /^Structures per mm³\. Gel A: mean 12\.0, 3 samples/ })).toBeTruthy();
    const dots = [...container.querySelectorAll<SVGElement>("[data-dot]")];
    expect(dots.map((d) => d.getAttribute("tabindex"))).toEqual(["0", "-1", "-1", "-1", "-1", "-1"]);
    // a whole number as one, never "10.0" (r10 injection L7)
    expect(dots[0]!.getAttribute("aria-label")).toBe("Gel A 1, Gel A: 10 per mm³");
    dots[0]!.focus();
    fireEvent.keyDown(dots[0]!, { key: "ArrowRight" });
    expect(dots[1]!.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(dots[1]!, { key: "End" });
    expect(dots[5]!.getAttribute("tabindex")).toBe("0");
  });

  it("keys a hollow dot in a figure, not under each chart on screen (the board says it once), and counts on short lines", () => {
    const extra: StripGroup = { ...groups[0]!, points: [...groups[0]!.points, { label: "Gel A 1b", value: 30, aux: true }], nAux: 1 };
    const { container, unmount } = render(<JournalDots metric={metric} groups={[extra, groups[1]!]} control={null} height={300} width={400} />);
    expect(container.textContent).not.toMatch(/extra field/);
    expect([...container.querySelectorAll("tspan")].map((t) => t.textContent)).toEqual(expect.arrayContaining(["3 samples", "+1 extra"]));
    unmount();
    const figure = render(<JournalDots metric={metric} groups={[extra, groups[1]!]} control={null} height={300} width={400} figure={{ axisTitle: "Density", fontPx: 9 }} />);
    expect(figure.container.textContent).toMatch(/extra field/);
  });

  it("draws both axis lines on screen as hairlines, and keeps a column's pitch in a wide place", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} />);
    // jsdom lays nothing out: the place is the chart's floor width, so the chart takes it whole
    expect(container.querySelectorAll("line[class*='axisLine']")).toHaveLength(2);
  });
});

describe("the journal dot chart with many conditions", () => {
  // fifteen conditions of two samples, their means close together: as on a crowded board
  const many = Array.from({ length: 15 }, (_, i) => group(`Group ${i + 1}`, i, [3000 + i * 7, 3100 + i * 7]));
  const rowsOf = (c: HTMLElement) => [...c.querySelectorAll("[data-row]")];

  it("turns on its side past eight: one row a condition, its name whole and level", () => {
    const { container } = render(<JournalDots metric={metric} groups={many} control={null} height={300} width={400} />);
    expect(rowsOf(container)).toHaveLength(15);
    const names = [...container.querySelectorAll("text.name")];
    expect(names.map((t) => t.lastChild?.textContent)).toEqual(many.map((g) => g.name));
    expect(names.every((t) => !t.getAttribute("transform"))).toBe(true);
    // eight short names stand level under their columns; eight that would have to lean take rows
    const short = many.slice(0, 8).map((g, i) => ({ ...g, name: String.fromCharCode(65 + i) }));
    const eight = render(<JournalDots metric={metric} groups={short} control={null} height={300} width={800} />);
    expect(rowsOf(eight.container)).toHaveLength(0);
    const leaning = render(<JournalDots metric={metric} groups={many.slice(0, 8)} control={null} height={300} width={400} />);
    expect(rowsOf(leaning.container)).toHaveLength(8);
    expect([...leaning.container.querySelectorAll("text.name")].every((t) => !t.getAttribute("transform"))).toBe(true);
  });

  it("writes every mean in one column at the right, and says the counts once, in words", () => {
    const { container } = render(<JournalDots metric={metric} groups={many} control={null} height={300} width={400} />);
    const values = [...container.querySelectorAll("text.meanValue")];
    expect(values).toHaveLength(many.length);
    expect(new Set(values.map((t) => t.getAttribute("x"))).size).toBe(1);
    expect(new Set(values.map((t) => t.getAttribute("y"))).size).toBe(many.length); // one a row, never on another
    const words = container.textContent ?? "";
    expect(words).toContain("2 samples in each condition");
    expect(words).not.toMatch(/n = /);
  });

  it("counts each row beside its name when the counts differ, a censored row as so many of its samples (r9 P6)", () => {
    const lambda = { column: "lambda_um", label: "Penetration constant λ", unit: "µm", format: "number", help: "" } as MetricSpec;
    const beyond: StripGroup = { ...group("Deep", 9, []), mean: null, n: 0, nPrimary: 6, missing: 6, censoredAbove: 6, censorBound: 475, censorBoundTop: 475, censoredBounds: [475, 475, 475, 475, 475, 475] };
    const rows = [...many.slice(0, 8), group("Three", 8, [3000, 3010, 3020]), beyond];
    const { container } = render(<JournalDots metric={lambda} groups={rows} control={null} height={300} width={600} />);
    const counts = [...container.querySelectorAll("[data-row] text.count")].map((t) => t.textContent);
    expect(counts).toEqual(expect.arrayContaining(["2", "3", "0 of 6"]));
    expect(container.textContent).toContain("samples");
    expect(container.textContent).not.toMatch(/n = /);
    // the six censored samples of a row drawn as one arrow at the axis's end, their count at its start (walk-5 L18)
    const arrows = [...container.querySelectorAll("[data-censored]")];
    expect(arrows.length).toBe(1);
    expect(arrows[0]!.querySelector("title")?.textContent).toBe("6 samples beyond: Deep: > 475 µm (right-censored)");
    expect(arrows[0]!.textContent).toContain("6 >");
  });

  it("draws no mean tick over a row of one sample: the dot is its own mean", () => {
    const one = [...many.slice(0, 9), group("Single", 9, [3050])];
    const { container } = render(<JournalDots metric={metric} groups={one} control={null} height={300} width={600} />);
    expect(container.querySelectorAll("[data-row='9'] line.mean")).toHaveLength(0);
    expect(container.querySelectorAll("[data-row='0'] line.mean")).toHaveLength(1);
  });

  it("cuts a long name to its column, whole in its tooltip, and says why a row has no mean", () => {
    const long = "A very long condition name that keeps going well past any reasonable chart label width";
    const none: StripGroup = { ...group("Empty", 3, []), mean: null, n: 0, nPrimary: 2, missing: 2 };
    const groups = [...many.slice(0, 8), group(long, 9, [1, 2]), none];
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} />);
    const name = [...container.querySelectorAll("text.name")].find((t) => t.textContent?.includes("A very long"))!;
    // cut in its middle: its start and its end both kept
    expect(name.lastChild?.textContent).toMatch(/^A very long.*….*width$/);
    expect(name.querySelector("title")?.textContent).toContain(long);
    expect([...container.querySelectorAll("text.count")].map((t) => t.textContent)).toContain("no value");
  });

  it("draws a box per row, a figure's axis title, and the compared pair's bracket", () => {
    const { container } = render(
      <JournalDots metric={metric} groups={many} control={null} height={300} width={600} options={{ kind: "box", dots: true, values: false, counts: false }} pair={{ a: "Group 1", b: "Group 3" }} bracket="q = 0.03" figure={{ axisTitle: "Structures per mm³", fontPx: 9 }} />,
    );
    expect(container.querySelectorAll(".box rect")).toHaveLength(15);
    expect(container.textContent).toContain("Structures per mm³");
    expect(container.textContent).toContain("q = 0.03");
    expect(container.querySelectorAll("text.meanValue")).toHaveLength(0);
    expect(container.textContent).not.toContain("in each condition");
  });
});

describe("whether a figure's names are cut, as laid out (r9 S28)", () => {
  const fig = { axisTitle: "Structures per mm³", fontPx: 9 };
  it("is the drawn chart's answer: rows that hold every name are not crowded, however many", () => {
    const rows = Array.from({ length: 12 }, (_, i) => group(`Blend ${i + 1} d`, i, [1, 2]));
    expect(namesCut({ metric, groups: rows, control: null, height: 300, width: 320, figure: fig })).toBe(false);
    const long = rows.map((g, i) => ({ ...g, name: `A long condition name number ${i + 1} that cannot fit beside its row` }));
    expect(namesCut({ metric, groups: long, control: null, height: 300, width: 320, figure: fig })).toBe(true);
    expect(namesCut({ metric, groups, control: null, height: 300, width: 400, figure: fig })).toBe(false);
  });
});

describe("censored values in columns (r9 FA1)", () => {
  it("are arrows at the axis's top, one a censored sample, each with its own stack's bound", () => {
    const lambda = { column: "lambda_um", label: "Penetration constant λ", unit: "µm", format: "number", help: "" } as MetricSpec;
    const part: StripGroup = { ...group("12 h", 1, [90, 110]), nPrimary: 4, missing: 2, censoredAbove: 2, censorBound: 139, censorBoundTop: 475, censoredBounds: [139, 475] };
    const { container } = render(<JournalDots metric={lambda} groups={[group("4 h", 0, [40, 50, 60]), part]} control={null} height={300} width={400} />);
    const arrows = [...container.querySelectorAll("[data-censored]")];
    // drawn in rows here: one arrow for the row, from the shallowest bound, with its count (walk-5 L18)
    expect(arrows.map((a) => a.querySelector("title")?.textContent)).toEqual(["2 samples beyond: 12 h: > 139 µm (right-censored)"]);
  });

  it("are one arrow a column, its count under it, never a block of heads (r12 aes N9)", () => {
    const lambda = { column: "lambda_um", label: "Penetration constant λ", unit: "µm", format: "number", help: "" } as MetricSpec;
    const deep: StripGroup = { ...group("B", 1, [90]), nPrimary: 4, missing: 3, censoredAbove: 3, censorBound: 400, censorBoundTop: 475, censoredBounds: [400, 475, 475] };
    const { container } = render(<JournalDots metric={lambda} groups={[group("A", 0, [40, 50, 60]), deep]} control={null} height={300} width={900} />);
    expect(container.querySelectorAll("[data-row]")).toHaveLength(0); // in columns
    const arrows = [...container.querySelectorAll("[data-censored]")];
    expect(arrows).toHaveLength(1);
    expect(arrows[0]!.textContent).toContain("3 >");
    expect(arrows[0]!.querySelector("title")?.textContent).toBe("3 samples beyond: B: > 400 µm (right-censored)");
  });
});

describe("the journal dot chart's mean values", () => {
  it("are each written clear of their column's dots, or kept in their bar's tooltip, in narrow columns", () => {
    // eight conditions (the most drawn in columns), each two dots either side of its mean (20.5, 25.5, …)
    const many = Array.from({ length: 8 }, (_, i) => group(`Group ${String(i + 1).padStart(2, "0")}`, i, [20 + 5 * i, 21 + 5 * i]));
    const { container } = render(<JournalDots metric={metric} groups={many} control={null} height={300} width={300} />);
    const dots = [...container.querySelectorAll<SVGElement>("[data-dot]")].map((d) => ({ x: Number(d.getAttribute("cx")), y: Number(d.getAttribute("cy")) }));
    const values = [...container.querySelectorAll<SVGTextElement>("text.meanValue")];
    const tipped = [...container.querySelectorAll("line title")].filter((t) => t.textContent?.startsWith("Mean "));
    expect(values.length + tipped.length).toBe(many.length);
    // a value's box (11 px text, a digit about 0.62 em wide) never meets a dot (radius 4.6)
    const em = 11;
    for (const v of values) {
      const [x, y, w] = [Number(v.getAttribute("x")), Number(v.getAttribute("y")), (v.textContent ?? "").length * 0.62 * em];
      const anchor = v.getAttribute("text-anchor") ?? "start";
      const [x0, x1] = anchor === "middle" ? [x - w / 2, x + w / 2] : anchor === "end" ? [x - w, x] : [x, x + w];
      for (const d of dots) {
        const apart = d.x + 4.6 <= x0 || d.x - 4.6 >= x1 || d.y + 4.6 <= y - 0.5 * em || d.y - 4.6 >= y + 0.5 * em;
        expect(apart, `${v.textContent} on a dot`).toBe(true);
      }
    }
  });
});

describe("a board's charts (r13 aes X4)", () => {
  const many = Array.from({ length: 10 }, (_, i) => group(`Condition ${i + 1}`, i, [i, i + 1]));
  function Board({ wide }: { wide: boolean }) {
    const orientation = useBoardOrientation();
    return (
      <BoardOrientation.Provider value={orientation}>
        <JournalDots metric={metric} groups={groups} control={null} height={300} />
        {wide && <JournalDots metric={metric} groups={many} control={null} height={300} />}
      </BoardOrientation.Provider>
    );
  }
  const layouts = (c: HTMLElement) => [...c.querySelectorAll("[data-layout]")].map((d) => d.getAttribute("data-layout"));

  it("draw one orientation: rows for every panel when any panel needs rows, and columns again when none does", () => {
    const { container, rerender } = render(<Board wide />);
    expect(layouts(container)).toEqual(["rows", "rows"]);
    rerender(<Board wide={false} />);
    expect(layouts(container)).toEqual(["columns"]);
  });

  it("leave an exported figure, drawn at its own width, as its own layout decides", () => {
    const { container } = render(
      <BoardOrientation.Provider value={{ any: true, say: () => {} }}>
        <JournalDots metric={metric} groups={groups} control={null} height={300} width={400} />
      </BoardOrientation.Provider>,
    );
    expect(layouts(container)).toEqual(["columns"]);
  });
});

describe("a column chart's counts (r13 aes N11)", () => {
  it("leaves out the count the board's header says once, never under each name", () => {
    const texts = (c: HTMLElement) => [...c.querySelectorAll("text")].map((t) => t.textContent);
    const said = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} options={COUNTS_SAID} />);
    expect(texts(said.container).some((t) => /^3 samples/.test(t ?? ""))).toBe(false);
    said.unmount();
    const own = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} />);
    expect(texts(own.container).some((t) => /^3 samples/.test(t ?? ""))).toBe(true);
  });
});
