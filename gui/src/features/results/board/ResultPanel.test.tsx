import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { withUnit, type MetricSpec, type StripGroup } from "../summaryModel";
import { metricInfo } from "@/lib/metrics";
import { ResultPanel } from "./ResultPanel";
import { TOOLS } from "@/lib/tools";
import type { Board } from "./useBoard";
import { NoBreakRanges, unitParts } from "./MeasureName";

// The dots need a laid-out width (jsdom has none): stand in for them.
vi.mock("./JournalDots", () => ({ JournalDots: () => <svg role="img" aria-label="Dots per condition" /> }));
// Open in Explore reads the catalog for the run's settings: none is served here.
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useAnalyses: () => ({ data: undefined }) }));

const group = (name: string, series: number, values: number[]): StripGroup =>
  ({ name, series, n: values.length, points: values.map((value, i) => ({ label: `${name}${i}`, value, aux: false })), missing: 0 }) as unknown as StripGroup;
const GROUPS = [group("Control", 6, [2, 178, 5]), group("Treated", 0, [88, 92, 95])];

function board(): Board {
  return { open: null, figure: null, control: "Control", table: { columns: [], rows: [] }, stacks: new Map(), spec: { labelColumn: "m" }, all: [{ column: "m" }, { column: "other" }], shown: [], tests: [], groupsOf: () => GROUPS, testsOf: () => [], omnibusOf: () => undefined, testedNames: [], setOpen: vi.fn(), setFigure: vi.fn() } as unknown as Board;
}

/** The items of the panel's "⋯" menu, opened as a click (or Enter on it) would. */
function moreItems(): string[] {
  fireEvent.click(screen.getByRole("button", { name: /^More for / }));
  // jsdom lays nothing out, so the menu stays unplaced (hidden) while it is open
  const items = [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map((i) => i.textContent ?? "");
  fireEvent.click(screen.getByRole("button", { name: /^More for / }));
  return items;
}

const metric = (over: Partial<MetricSpec>): MetricSpec => ({ column: "m", label: "Measure", unit: "", format: "number", help: "", ...over }) as MetricSpec;

describe("a panel head's unit", () => {
  it("is split out where labelWithUnit puts it, so it can be drawn in grey and the words stay one form (r10 aesthetic 12)", () => {
    expect(unitParts("Normalised AUC, 0–200 µm", "µm")).toEqual(["Normalised AUC", " (µm)", ", 0–200 µm"]);
    expect(unitParts("Viability (by area)", "%")).toEqual(["Viability (by area", ", %", ")"]);
    expect(unitParts("Network length", "µm")).toEqual(["Network length", " (µm)", ""]);
    // an axis names the unit once: never "(by area) (%)" (walk-4 L1)
    expect(withUnit("Viability (by area)", "percent")).toBe("Viability (by area, %)");
    expect(withUnit("Viability (by area, %)", "percent")).toBe("Viability (by area, %)");
    expect(unitParts("Structures found", "")).toEqual(["Structures found", "", ""]);
    expect(unitParts("Live cells per mm²", "/mm²")).toEqual(["Live cells per mm²", " (/mm²)", ""]);
  });

  it("holds a range on one line, never broken after its dash, its words unchanged (r12 desktop X11)", () => {
    const { container } = render(<NoBreakRanges text=", 0–100 µm and 3–4" />);
    expect(container.textContent).toBe(", 0–100 µm and 3–4");
    expect([...container.querySelectorAll("span")].map((s) => s.textContent)).toEqual(["0–100 µm", "3–4"]);
  });
});

describe("a board panel", () => {
  it("draws an angle measure as a rose, so 178° sits beside 2°", () => {
    render(<ResultPanel board={board()} metric={metric({ column: "texture_orientation_deg", label: "Texture direction", unit: "°", circular: 180 })} />, { wrapper: MemoryRouter });
    expect(screen.getByRole("img", { name: /^Texture direction\. Control: 3 samples, most between/ })).toBeInTheDocument();
  });

  it("never ranks an angle highest or lowest, nor offers a test or trend of it (r13 corr M-new1)", () => {
    render(<ResultPanel board={board()} metric={metric({ column: "texture_orientation_deg", label: "Texture direction", unit: "°", circular: 180 })} />, { wrapper: MemoryRouter });
    expect(screen.getAllByText(/An angle: not ranked or tested/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Highest|lowest/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Test/ })).toBeNull();
  });

  it("draws the rose's control in the colour the user chose for it", () => {
    const chosen = [{ ...GROUPS[0]!, color: "#123456" }, GROUPS[1]!];
    const b = { ...board(), groupsOf: () => chosen } as Board;
    const { container } = render(<ResultPanel board={b} metric={metric({ column: "texture_orientation_deg", label: "Texture direction", unit: "°", circular: 180 })} />, {
      wrapper: MemoryRouter,
    });
    const fills = [...container.querySelectorAll("path")].map((p) => p.style.fill);
    expect(fills).toContain("#123456");
    expect(fills.some((f) => f.startsWith("var(--c-1"))).toBe(true);
  });

  it("shows the unit once in a head, alike for every window: after the measure, before the window", () => {
    const { unmount } = render(<ResultPanel board={board()} metric={metric({ column: "auc_norm_0_100um", label: "Normalised AUC, 0–100 µm", unit: "µm" })} />, { wrapper: MemoryRouter });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/^Normalised AUC \(µm\), 0–100 µm$/);
    unmount();
    render(<ResultPanel board={board()} metric={metric({ column: "auc_norm_full", label: "Normalised AUC, full depth", unit: "µm" })} />, { wrapper: MemoryRouter });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/^Normalised AUC \(µm\), full depth$/);
  });

  it("names its head with the measure as one plain text, never the drawn pieces an engine joins with a space (r14 desktop L5)", () => {
    render(<ResultPanel board={board()} metric={metric({ column: "auc_norm_0_50um", label: "Normalised AUC, 0–50 µm", unit: "µm" })} />, { wrapper: MemoryRouter });
    expect(screen.getByRole("heading", { level: 2 })).toHaveAttribute("aria-label", "Normalised AUC (µm), 0–50 µm");
  });

  it("writes every unit in one pattern, the measure then its unit in brackets, as its axis does (r9 I2, P29, P52)", () => {
    render(<ResultPanel board={board()} metric={metric({ column: "lambda_um", label: "Penetration constant λ", unit: "µm" })} />, { wrapper: MemoryRouter });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/^Penetration constant λ \(µm\)$/);
  });

  it("leaves 'not one of the main measures' to the results list's Not tested heading, never under each panel (aes N3)", () => {
    render(<ResultPanel board={{ ...board(), testedNames: ["Volume fraction"] } as unknown as Board} metric={metric({ column: "n_objects", label: "Objects counted" })} />, { wrapper: MemoryRouter });
    expect(screen.queryByText(/Not tested/)).toBeNull();
  });

  it("says why a measure the run refused to test is untested, though no sample has a value to draw (r38 synthetic F2)", () => {
    const why = "the window ends inside the first 3 slices every profile is normalised to";
    const empty = (name: string) => ({ name, series: 0, n: 0, nPrimary: 3, nAux: 0, mean: NaN, points: [], missing: 3 }) as unknown as StripGroup;
    const test = { metric: "auc_normalized", window: "0_5um", a: "A", b: "B", nA: null, nB: null, p: null, q: null, delta: null, test: "", correction: "", reason: why };
    const refused = { ...board(), groupsOf: () => [empty("A"), empty("B")], testsOf: () => [test] } as unknown as Board;
    render(<ResultPanel board={refused} metric={metric({ column: "m", label: "Normalised AUC, 0–5 µm" })} />, { wrapper: MemoryRouter });
    expect(screen.getByText(`Not tested: ${why}.`)).toBeInTheDocument();
  });

  it("draws any other measure as dots per condition", () => {
    render(<ResultPanel board={board()} metric={metric({ column: "volume_fraction", label: "Share of gel volume" })} />, { wrapper: MemoryRouter });
    expect(screen.getByRole("img", { name: "Dots per condition" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /most between/ })).toBeNull();
  });

  it("offers a test of a measure the run did not test (a quant run's object counts), and Compare once it was tested", () => {
    // the run's tests cover the network measures only: n_objects has none
    const { unmount } = render(<ResultPanel board={board()} metric={metric({ column: "n_objects", label: "Objects counted" })} />, { wrapper: MemoryRouter });
    expect(screen.getByRole("button", { name: "Test the conditions on Objects counted" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Compare conditions/ })).toBeNull();
    unmount();
    const tested = { ...board(), testsOf: () => [{ a: "Control", b: "Treated", q: 0.2, p: 0.2, delta: 1 }] } as unknown as Board;
    render(<ResultPanel board={tested} metric={metric({ column: "n_objects", label: "Objects counted" })} />, { wrapper: MemoryRouter });
    expect(screen.getByRole("button", { name: "Compare conditions on Objects counted" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Test the conditions on/ })).toBeNull();
  });

  it("does not repeat on each card that every condition has one sample: the list's note says it once (r31 real-data F5)", () => {
    const single = [group("A", 0, [1]), group("B", 1, [4])].map((g) => ({ ...g, nPrimary: 1 }));
    render(<ResultPanel board={{ ...board(), control: null, groupsOf: () => single } as unknown as Board} metric={metric({})} />, { wrapper: MemoryRouter });
    expect(screen.queryByText(/every condition has one sample/)).toBeNull();
  });

  it("says the Kruskal–Wallis test across three or more conditions read with no control, in one line (r10 aesthetic 3)", () => {
    const omnibus = { measure: "m", h: 21.84, df: 2, p: 0.0013, q: 0.0041, p_method: "permutation", p_bound: false, n: 9, n_groups: 3, reason: "" };
    const three = [group("A", 0, [1, 2, 3]), group("B", 1, [4, 5, 6]), group("C", 2, [7, 8, 9])].map((g, i) => ({ ...g, nPrimary: 3, mean: 2 + 3 * i }));
    const tested = { ...board(), control: null, groupsOf: () => three, testsOf: () => [{ a: "C", b: "A", q: 0.2, p: 0.2, delta: 1 }], omnibusOf: () => omnibus } as unknown as Board;
    const { unmount } = render(<ResultPanel board={tested} metric={metric({})} />, { wrapper: MemoryRouter });
    const line = screen.getByText("Kruskal–Wallis across 3 conditions · p = 0.0013 · q = 0.0041");
    expect(line).toHaveAttribute("title", expect.stringContaining("H = 21.8 (df 2), permutation p, seeded"));
    // the lead gives its pair's q: the pair's statistics are on its hover, not a second line
    expect(screen.getByText(/^Highest in C, lowest in A · /)).toHaveAttribute("title", expect.stringMatching(/^Highest vs lowest: C vs A · δ/));
    expect(screen.queryByText(/^Highest vs lowest: /)).toBeNull();
    unmount();
    // with a control each condition is read against it: no test across them all on the panel
    render(<ResultPanel board={{ ...tested, control: "A" } as Board} metric={metric({})} />, { wrapper: MemoryRouter });
    expect(screen.queryByText(/^Kruskal–Wallis across/)).toBeNull();
  });

  it("offers no test where too few samples leave nothing to compare", () => {
    const one = { ...board(), groupsOf: () => [group("Control", 6, [2]), group("Treated", 0, [9])] } as unknown as Board;
    render(<ResultPanel board={one} metric={metric({ column: "n_objects" })} />, { wrapper: MemoryRouter });
    expect(screen.queryByRole("button", { name: /^Test the conditions on/ })).toBeNull();
  });

  it("offers the agreement with another measure only when the run has one", () => {
    const { unmount } = render(<ResultPanel board={board()} metric={metric({})} />, { wrapper: MemoryRouter });
    expect(moreItems()).toContain("Agree with another measure…");
    unmount();
    render(<ResultPanel board={{ ...board(), all: [metric({})] } as Board} metric={metric({})} />, { wrapper: MemoryRouter });
    expect(moreItems()).not.toContain("Agree with another measure…");
  });

  it("offers a trend only across three or more conditions that have a value", () => {
    const saturated = [group("4 h", 0, [90]), group("12 h", 1, [200]), group("24 h", 2, []), group("72 h", 3, [])];
    const { unmount } = render(<ResultPanel board={{ ...board(), groupsOf: () => saturated } as Board} metric={metric({})} />, { wrapper: MemoryRouter });
    expect(moreItems()).not.toContain(`${TOOLS.trend.name}…`);
    unmount();
    const three = [...saturated.slice(0, 2), group("24 h", 2, [300])];
    render(<ResultPanel board={{ ...board(), groupsOf: () => three } as Board} metric={metric({})} />, { wrapper: MemoryRouter });
    expect(moreItems()).toContain(`${TOOLS.trend.name}…`);
  });

  it("keeps one action as a word and the rest in its ⋯ menu, reachable from the keyboard", () => {
    const tested = { ...board(), testsOf: () => [{ a: "Control", b: "Treated", q: 0.2, p: 0.2, delta: 1 }] } as unknown as Board;
    render(<ResultPanel board={tested} metric={metric({})} />, { wrapper: MemoryRouter });
    const actions = screen.getByRole("group", { name: "What to do with Measure" });
    expect([...actions.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Compare conditions on Measure", "More for Measure"]);
    expect(moreItems()).toEqual(["Plan sample size", "Make a figure…", "Agree with another measure…", "Show samples", "Download values as CSV"]);
    // no row of actions under the chart: the caption is the panel's last line, in the foot block that pins it to the bottom (design r1b L5)
    const foot = screen.getByRole("region").lastElementChild;
    expect(foot?.className).toMatch(/foot/);
    expect(foot?.lastElementChild?.tagName).toBe("P");
  });

  it("never repeats a unit in its heading, a depth window's own µm included", () => {
    for (const column of ["auc_normalized_0_100um", "auc_normalized_full", "auc_absolute_0_100um", "lambda_um", "window_covered_um_0_200um"]) {
      const m = { ...metricInfo(column), column } as MetricSpec;
      const { unmount } = render(<ResultPanel board={{ ...board(), all: [m] } as Board} metric={m} />, { wrapper: MemoryRouter });
      const words = (screen.getByRole("heading", { level: 2 }).textContent ?? "").replace(/([^\s])(µm|%|×|°)/g, "$1 $2").split(/[\s,]+/);
      for (const unit of ["µm", "%", "×", "°"]) expect(words.filter((w) => w === unit).length, `${column}: ${words.join(" ")}`).toBeLessThanOrEqual(1);
      unmount();
    }
  });
});
