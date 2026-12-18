import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MetricSpec } from "../summaryModel";
import { ResultList, testedElsewhere } from "./ResultList";
import type { Board } from "./useBoard";
import { trendGiven } from "@/features/commands/commandModel";

// no trend run before: the offers read as on a fresh run
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useJobs: () => ({ data: [] }), useRuns: () => [] }));

describe("a measure the run tested in other units (paper 15)", () => {
  it("is listed as tested in those units, never counted among the untested", () => {
    const area = metric("mean_cluster_area_um2", "Mean cluster area");
    const share = metric("volume_fraction", "Share of gel volume");
    const b = board({ shown: [share, area], all: [share, area], testedNames: ["Mean cluster area"], testedUnits: new Map([["Mean cluster area", "px"]]) });
    expect(testedElsewhere(b, area)).toBe("Tested in px");
    expect(testedElsewhere(b, share)).toBeNull();
    render(<ResultList board={b} onShow={vi.fn()} />);
    expect(within(screen.getByRole("button", { name: /^Mean cluster area/ })).getByText("Tested in px")).toBeInTheDocument();
  });
});

const metric = (column: string, label: string): MetricSpec => ({ column, label, unit: "", format: "number", help: "" }) as MetricSpec;
const SHARE = metric("volume_fraction", "Share of gel volume");
const COUNT = metric("n_domains", "Structures found");

function board(over: Partial<Board>): Board {
  return {
    shown: [SHARE, COUNT],
    all: [SHARE, COUNT],
    open: null,
    figure: null,
    // two conditions of a few samples: a design that could be tested, unless a test says otherwise
    groupsOf: () => [{ name: "A", n: 3, nPrimary: 3 }, { name: "B", n: 3, nPrimary: 3 }] as never,
    testsOf: () => [],
    omnibusOf: () => undefined,
    testedNames: [],
    spec: { labelColumn: "label" },
    run: { path: "/run", config: {} },
    table: { columns: [], rows: [] },
    toggle: vi.fn(),
    resetMeasures: vi.fn(),
    ...over,
  } as unknown as Board;
}

const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

describe("the results index", () => {
  it("marks the measure whose tool is open", () => {
    render(<ResultList board={board({ open: { column: SHARE.column, tool: "compare" } })} onShow={vi.fn()} />);
    expect(row("Share of gel volume")).toHaveAttribute("aria-current", "true");
    expect(within(row("Share of gel volume")).getByText("Comparing conditions")).toBeInTheDocument();
    expect(row("Structures found")).not.toHaveAttribute("aria-current");
  });

  it("offers to add only the measures not on the board, matched by column", () => {
    const depth = metric("density_per_mm3", "Structures per mm³");
    // the board's usual measures come as their own objects, equal in column to those in `all`
    render(<ResultList board={board({ shown: [{ ...SHARE }, { ...COUNT }], all: [SHARE, COUNT, depth] })} onShow={vi.fn()} />);
    expect(screen.getByRole("button", { name: "1 more measure" })).toBeInTheDocument();
  });

  it("never offers a check of the image or the fit, or a record of the run, as a measure to add (r29 real-data E3 / P40)", () => {
    const imaged = metric("max_depth_um", "Depth imaged");
    const floor = metric("lambda_I0", "Fitted surface intensity");
    const calibration = metric("lambda_fit_ok", "Fit accepted");
    const depth = metric("density_per_mm3", "Structures per mm³");
    render(<ResultList board={board({ tool: "depth", shown: [SHARE, COUNT], all: [SHARE, COUNT, imaged, floor, calibration, depth] } as Partial<Board>)} onShow={vi.fn()} />);
    // only the measure of the sample is left to add
    expect(screen.getByRole("button", { name: "1 more measure" })).toBeInTheDocument();
  });

  it("lists the tested measures strongest first, each with its largest effect in words, so the one that differs most is on top", () => {
    const t = (metricCol: string, q: number, delta: number) => ({ metric: metricCol, window: "", a: "A", b: "B", nA: 3, nB: 3, p: q, q, delta, test: "", correction: "", reason: "" });
    const DENSITY = metric("density_per_mm3", "Structures per mm³");
    const tests = { volume_fraction: [t("volume_fraction", 0.3, 0.4)], density_per_mm3: [t("density_per_mm3", 0.094, -1)] } as Record<string, ReturnType<typeof t>[]>;
    render(<ResultList board={board({ shown: [SHARE, COUNT, DENSITY], all: [SHARE, COUNT, DENSITY], testsOf: (c: string) => tests[c] ?? [] })} onShow={vi.fn()} />);
    const rows = screen.getAllByRole("button").filter((b) => b.hasAttribute("data-go"));
    // the effect in words is each row's description, its name what the screen shows (desktop r46 AX-6)
    expect(rows.map((b) => b.textContent)).toEqual(["Structures per mm³ No clear difference", "Share of gel volume No clear difference", "Structures found"]);
    expect(rows.map((b) => b.getAttribute("aria-label"))).toEqual(rows.map((b) => b.textContent));
    expect(rows.map((b) => b.title)).toEqual(["No clear difference · samples don't overlap", "No clear difference · medium effect", ""]);
    expect(screen.getByText("Strongest first")).toBeInTheDocument();
    // the untested measure is listed apart, under its own heading, never ranked among the tested (r10 cells U-h)
    expect(within(screen.getByRole("list", { name: "Not tested" })).getByRole("button", { name: /^Structures found/ })).toBeInTheDocument();
  });

  it("names a row by the words it shows, a space between the measure and its gist, so an engine matching the two finds one (r14 desktop L5, WCAG 2.5.3)", () => {
    const t = (metricCol: string, q: number, delta: number) => ({ metric: metricCol, window: "", a: "A", b: "B", nA: 3, nB: 3, p: q, q, delta, test: "", correction: "", reason: "" });
    const DENSITY = metric("density_per_mm3", "Structures per mm³");
    const SIZE = { ...metric("typical_diameter", "Typical diameter"), unit: "µm" } as MetricSpec;
    const tests = { volume_fraction: [t("volume_fraction", 0.3, 0.4)], density_per_mm3: [t("density_per_mm3", 0.094, -1)] } as Record<string, ReturnType<typeof t>[]>;
    render(<ResultList board={board({ shown: [SHARE, DENSITY, SIZE, COUNT], all: [SHARE, DENSITY, SIZE, COUNT], testsOf: (c: string) => tests[c] ?? [] })} onShow={vi.fn()} />);
    const rows = screen.getAllByRole("button").filter((b) => b.hasAttribute("data-go"));
    expect(rows).toHaveLength(4);
    for (const b of rows) expect((b.textContent ?? "").replace(/\s+/g, " ").trim()).toBe(b.getAttribute("aria-label"));
  });

  it("names conditions without the start they all share, so the gist keeps the word that tells them apart (r9 I3)", () => {
    const g = (name: string, values: number[]) => ({ name, series: 0, points: values.map((value) => ({ label: name, value, aux: false })), mean: values.reduce((a, v) => a + v, 0) / values.length, n: values.length, nPrimary: values.length, nAux: 0, missing: 0 });
    const groups = [g("_stain_14D › Soft gel 14D stain middle", [1, 2, 3]), g("_stain_14D › Stiff gel 14D stain middle", [7, 8, 9])];
    const t = { metric: SHARE.column, window: "", a: groups[1]!.name, b: groups[0]!.name, nA: 3, nB: 3, p: 0.01, q: 0.01, delta: 1, test: "", correction: "", reason: "" };
    const { unmount } = render(<ResultList board={board({ shown: [SHARE], all: [SHARE], groupsOf: () => groups as never, testsOf: (c: string) => (c === SHARE.column ? [t] : []) })} onShow={vi.fn()} />);
    expect(within(row("Share of gel volume")).getByText("Higher in Stiff gel 14D stain middle")).toBeInTheDocument();
    unmount();
    // a shared start that leaves only numbers ("Day 1", "Day 5") is kept: never "Higher in condition 5" beside a panel saying "Day 5"
    const days = [g("Day 1", [1, 2, 3]), g("Day 5", [7, 8, 9])];
    const d = { ...t, a: "Day 5", b: "Day 1" };
    render(<ResultList board={board({ shown: [SHARE], all: [SHARE], groupsOf: () => days as never, testsOf: (c: string) => (c === SHARE.column ? [d] : []) })} onShow={vi.fn()} />);
    expect(within(row("Share of gel volume")).getByText("Higher in Day 5")).toBeInTheDocument();
  });

  it("titles the list 'Measures' when nothing was tested, and says why when the design rules tests out (r9 U8, P32)", () => {
    const one = [{ name: "Only", n: 3, nPrimary: 3 }];
    render(<ResultList board={board({ groupsOf: () => one as never })} onShow={vi.fn()} />);
    expect(screen.queryByText("Strongest first")).toBeNull();
    expect(screen.getByText("Measures")).toBeInTheDocument();
    expect(screen.getByText("One condition: no tests")).toBeInTheDocument();
    // the note says why once: no row repeats "Not tested" under it (design r3 R3-5)
    expect(screen.queryByText("Not tested")).toBeNull();
  });

  it("says a measure differs overall when only its test across all conditions is clear (r9 S1, P4)", () => {
    const t = { metric: "volume_fraction", window: "", a: "A", b: "B", nA: 3, nB: 3, p: 0.3, q: 0.3, delta: 1, test: "", correction: "", reason: "" };
    const omnibus = { measure: "volume_fraction", h: 9, df: 3, p: 0.001, q: 0.0034, p_method: "exact", p_bound: false, n: 12, n_groups: 4, reason: "" };
    render(<ResultList board={board({ testsOf: (c: string) => (c === SHARE.column ? [t] : []), omnibusOf: (c: string) => (c === SHARE.column ? omnibus : undefined) })} onShow={vi.fn()} />);
    expect(within(row("Share of gel volume")).getByText("Differ overall")).toBeInTheDocument();
  });

  it("gives a measure equal to one above it in every sample that one's verdict (r9 cells I7)", () => {
    const PIECES = metric("n_components", "Separate pieces");
    const OBJECTS = metric("n_objects", "Objects counted");
    const table = { columns: ["n_components", "n_objects"], rows: [[3, 3], [5, 5]] };
    render(<ResultList board={board({ shown: [PIECES, OBJECTS], all: [PIECES, OBJECTS], table } as never)} onShow={vi.fn()} />);
    expect(within(row("Objects counted")).getByText("Same as Separate pieces")).toBeInTheDocument();
  });

  it("names the measure the run tested in a twin's place, in any order, and says so under 'more measures' too (r15 correctness N4)", () => {
    const JUNCTIONS = metric("n_junctions", "Junctions");
    const NODES = metric("n_junction_nodes", "Junction nodes");
    const table = { columns: ["volume_fraction", "n_junctions", "n_junction_nodes"], rows: [[1, 3, 3], [2, 5, 5], [3, 4, 4]] };
    const t = (column: string, q: number | null, sameAs?: string) => ({ metric: column, window: "", a: "A", b: "B", nA: 3, nB: 3, p: q, q, delta: 1, test: "", correction: "", reason: sameAs ? "the same values …" : "", ...(sameAs ? { sameAs } : {}) });
    const tests: Record<string, ReturnType<typeof t>[]> = { volume_fraction: [t("volume_fraction", 0.01)], n_junctions: [t("n_junctions", 0.4)], n_junction_nodes: [t("n_junction_nodes", null, "n_junctions")] };
    const testsOf = (c: string) => tests[c] ?? [];
    // the twin listed before the measure tested in its place: still the twin that says "Same as"
    const { unmount } = render(<ResultList board={board({ shown: [SHARE, NODES, JUNCTIONS], all: [SHARE, NODES, JUNCTIONS], table, testsOf } as never)} onShow={vi.fn()} />);
    expect(within(row("Junction nodes")).getByText("Same as Junctions")).toBeInTheDocument();
    expect(within(row("Junctions")).queryByText(/Same as/)).toBeNull();
    unmount();
    // off the board, folded under "1 more measure"
    render(<ResultList board={board({ shown: [SHARE, JUNCTIONS], all: [SHARE, JUNCTIONS, NODES], table, testsOf } as never)} onShow={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "1 more measure" }));
    const more = screen.getByRole("list", { name: "Measures to add" });
    expect(within(more).getByRole("button", { name: /^Junction nodes.*Same as Junctions$/ })).toBeInTheDocument();
  });

  it("lists a twin of an untested measure with it under Not tested, never ranked above it (r14 ood L21)", () => {
    const PIECES = metric("n_components", "Separate pieces");
    const OBJECTS = metric("n_objects", "Objects counted");
    const table = { columns: ["volume_fraction", "n_components", "n_objects"], rows: [[1, 3, 3], [2, 5, 5]] };
    const t = { metric: "volume_fraction", window: "", a: "A", b: "B", nA: 3, nB: 3, p: 0.01, q: 0.01, delta: 1, test: "", correction: "", reason: "" };
    render(<ResultList board={board({ shown: [SHARE, PIECES, OBJECTS], all: [SHARE, PIECES, OBJECTS], table, testsOf: (c: string) => (c === SHARE.column ? [t] : []) } as never)} onShow={vi.fn()} />);
    const untested = screen.getByRole("list", { name: "Not tested" });
    expect(within(untested).getByRole("button", { name: /^Separate pieces/ })).toBeInTheDocument();
    expect(within(untested).getByRole("button", { name: /^Objects counted/ })).toBeInTheDocument();
  });

  it("says on the row of an untested measure the reason the run gave in words, and nothing for a bare count (r38 synthetic F2)", () => {
    const WINDOW = metric("auc_normalized_0_5um", "Normalised AUC, 0–5 µm");
    const why = "the window ends inside the first 3 slices every profile is normalised to";
    const t = (reason: string) => ({ metric: "auc_normalized", window: "0_5um", a: "A", b: "B", nA: null, nB: null, p: null, q: null, delta: null, test: "", correction: "", reason });
    const make = (reason: string) => board({ shown: [SHARE, WINDOW], all: [SHARE, WINDOW], testsOf: (c: string) => (c === WINDOW.column ? [t(reason)] : []) });
    // none of the run's measures tested (every window refused), and among others that were
    const alone = render(<ResultList board={make(why)} onShow={vi.fn()} />);
    expect(within(row("Normalised AUC, 0–5 µm")).getByText(`Not tested: ${why}`)).toBeInTheDocument();
    alone.unmount();
    const tested = { metric: "volume_fraction", window: "", a: "A", b: "B", nA: 3, nB: 3, p: 0.3, q: 0.3, delta: 0.4, test: "", correction: "", reason: "" };
    const apart = render(<ResultList board={board({ shown: [SHARE, WINDOW], all: [SHARE, WINDOW], testsOf: (c: string) => (c === SHARE.column ? [tested] : [t(why)]) })} onShow={vi.fn()} />);
    expect(within(within(screen.getByRole("list", { name: "Not tested" })).getByRole("button", { name: /^Normalised AUC/ })).getByText(why)).toBeInTheDocument();
    apart.unmount();
    render(<ResultList board={make("n<2")} onShow={vi.fn()} />);
    expect(row("Normalised AUC, 0–5 µm")).toHaveAccessibleName("Normalised AUC, 0–5 µm Not tested");
  });

  it("marks one tool in progress at a time: the figure sheet, while it is up, not the comparison under it", () => {
    render(<ResultList board={board({ open: { column: SHARE.column, tool: "compare" }, figure: COUNT.column })} onShow={vi.fn()} />);
    expect(screen.getAllByRole("button", { current: true })).toHaveLength(1);
    expect(within(row("Structures found")).getByText("Making a figure")).toBeInTheDocument();
    expect(screen.queryByText("Comparing conditions")).toBeNull();
    expect(within(row("Share of gel volume")).getByText("Not tested")).toBeInTheDocument();
  });

  it("offers a trend for the untested measures of an ordered series, a comparison of groups otherwise (paper r10)", () => {
    const g = (name: string) => ({ name, series: 0, points: [], mean: 1, n: 3, nPrimary: 3, nAux: 0, missing: 0 });
    const course = [g("1 day"), g("2 days"), g("3 days")];
    const { unmount } = render(<ResultList board={board({ control: null, groupsOf: () => course as never })} onShow={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Test a trend in the 2 untested" })).toBeInTheDocument();
    unmount();
    render(<ResultList board={board({ control: null, groupsOf: () => [g("Gel A"), g("Gel B")] as never })} onShow={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Test the 2 untested" })).toBeInTheDocument();
  });

  it("counts in its trend offer exactly the measures the trend dialog opens ticked (r13 paper N3)", () => {
    const g = (name: string) => ({ name, series: 0, points: [], mean: 1, n: 3, nPrimary: 3, nAux: 0, missing: 0 });
    const course = [g("1 day"), g("2 days"), g("3 days")];
    // the full depth spans 475–499 µm with 4.8 µm steps: its values do not compare between the stacks
    const table = {
      columns: ["group", "role", "auc_normalized_0_100um", "auc_normalized_full", "window_covered_um_full", "voxel_z_um", "n_objects"],
      rows: [
        ["1 day", "primary", 1, 10, 475.2, 4.8, 3],
        ["2 days", "primary", 2, 20, 480, 4.8, 4],
        ["3 days", "primary", 3, 30, 499.2, 4.8, 6],
      ],
      truncated: false,
    };
    const measures = [metric("auc_normalized_0_100um", "Normalised AUC, 0–100 µm"), metric("auc_normalized_full", "Normalised AUC, full depth"), metric("n_objects", "Objects counted")];
    render(<ResultList board={board({ control: null, shown: measures, all: measures, table, groupsOf: () => course as never } as never)} onShow={vi.fn()} />);
    const offer = screen.getByRole("button", { name: /^Test a trend in/ });
    expect(offer).toHaveAccessibleName("Test a trend in the 2 of the 3 untested");
    expect(offer.title).toContain("(the 2 of the 3 untested that can be compared)");
    const asked = { metrics: measures.map((m) => m.column), analyses: ["trend"] };
    expect(trendGiven(table, asked).metrics).toEqual(["auc_normalized_0_100um", "n_objects"]);
  });

  it("counts in its Compare offer only the measures Compare opens ticked, never a full depth over stacks of different depths (r14 walk-6 N3)", () => {
    const g = (name: string) => ({ name, series: 0, points: [], mean: 1, n: 3, nPrimary: 3, nAux: 0, missing: 0 });
    const table = {
      columns: ["group", "role", "auc_absolute_0_100um", "auc_absolute_full", "window_covered_um_full", "voxel_z_um", "n_objects"],
      rows: [
        ["Gel A", "primary", 1, 10, 475.2, 4.8, 3],
        ["Gel B", "primary", 3, 30, 499.2, 4.8, 6],
      ],
      truncated: false,
    };
    const measures = [metric("auc_absolute_0_100um", "Absolute AUC, 0–100 µm"), metric("auc_absolute_full", "Absolute AUC, full depth"), metric("n_objects", "Objects counted")];
    render(<ResultList board={board({ control: null, shown: measures, all: measures, table, groupsOf: () => [g("Gel A"), g("Gel B")] as never } as never)} onShow={vi.fn()} />);
    expect(screen.getByRole("button", { name: /^Test the/ })).toHaveAccessibleName("Test the 2 that can be tested");
    expect(trendGiven(table, { metrics: measures.map((m) => m.column) }, "stats").metrics).toEqual(["auc_absolute_0_100um", "n_objects"]);
  });

  it("names each measure with its unit as its panel does, the unit apart (r10 aesthetic 12)", () => {
    const depth = { ...metric("lambda_um", "Penetration constant λ"), unit: "µm" };
    render(<ResultList board={board({ shown: [depth], all: [depth] })} onShow={vi.fn()} />);
    expect(row("Penetration constant λ \\(µm\\)")).toBeInTheDocument();
    expect(within(row("Penetration constant λ")).getByText("(µm)")).toBeInTheDocument();
  });
});
