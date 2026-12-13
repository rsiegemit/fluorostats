// Release regressions of the results board (review rounds 9 to 11): each test fails if its bug returns.
//   D1  paper r9 H2, four r9 walks (H1, H2, H5): the headline and the rail said
//       "every q >= 0.05" / "No clear difference" while Kruskal-Wallis q < 0.05
//   D3  paper r9 H2, paper r10 H2: the measures the user switched on stayed "Not tested"
//   D4  paper r9 H3, paper r10 H3: "Test these N" opened pairwise Compare, not the trend, for an ordered series

import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Contrast, MetricSpec } from "../summaryModel";
import { BoardBar, boardCaveat } from "../BoardBar";
import { ResultList } from "./ResultList";
import { EVERY_MEASURE, type Board } from "./useBoard";

// The commands run on whatever they are given: show what the dialog was given instead of opening it.
vi.mock("@/features/commands/CommandDialog", () => ({
  CommandDialog: ({ command, given }: { command: string; given?: Record<string, unknown> }) => <p data-testid="dialog">{JSON.stringify({ command, given })}</p>,
}));
const { done } = vi.hoisted(() => ({ done: { jobs: [] as unknown[], runs: [] as unknown[] } }));
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useJobs: () => ({ data: done.jobs }), useRuns: () => done.runs }));

const metric = (column: string, label: string): MetricSpec => ({ column, label, unit: "", format: "number", help: "" }) as MetricSpec;
const SHARE = metric("volume_fraction", "Share of gel volume");
const COUNT = metric("n_domains", "Structures found");
const LENGTH = metric("total_length", "Total length");

const group = (name: string, values: number[]) => ({
  name,
  series: 0,
  points: values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })),
  mean: values.reduce((a, v) => a + v, 0) / values.length,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
});

const pair = (column: string, a: string, b: string, q: number, family = ""): Contrast => ({
  metric: column,
  window: "",
  a,
  b,
  nA: 3,
  nB: 3,
  p: q,
  q,
  delta: 1,
  test: "Mann-Whitney U, two-sided",
  correction: "Benjamini-Hochberg",
  reason: "",
  family,
});

const kruskal = (measure: string, q: number) => ({ measure, h: 9, df: 3, p: q, q, p_method: "exact", p_bound: false, n: 12, n_groups: 4, reason: "" });

function board(over: Partial<Board>): Board {
  return {
    shown: [SHARE, COUNT],
    all: [SHARE, COUNT],
    open: null,
    figure: null,
    control: null,
    groupsOf: () => [],
    testsOf: () => [],
    omnibusOf: () => undefined,
    testedNames: [],
    optedIn: new Set<string>(),
    spec: { labelColumn: "label", groupColumn: "group" },
    perSamplePath: "/run/per_sample.csv",
    run: { path: "/run", config: {} },
    table: { columns: [], rows: [] },
    tests: [],
    trend: null,
    setTrend: vi.fn(),
    toggle: vi.fn(),
    resetMeasures: vi.fn(),
    ...over,
  } as unknown as Board;
}

const conditions = ["A", "B", "C", "D"].map((name, i) => group(name, [i * 3 + 1, i * 3 + 2, i * 3 + 3]));

describe("D1: the board's headline agrees with the test across all conditions", () => {
  // three measures, 3 samples a condition: no pair can reach p below 0.1, yet each Kruskal-Wallis is clear (the case of the report)
  const measures = [SHARE, COUNT, LENGTH];
  const kw = new Map([[SHARE.column, 0.0034], [COUNT.column, 0.0076], [LENGTH.column, 0.0076]]);
  const pairs = measures.flatMap((m) => [pair(m.column, "A", "B", 0.3), pair(m.column, "A", "D", 0.3)]);
  const wired = (omnibusOf: Board["omnibusOf"]) => board({ shown: measures, all: measures, tests: pairs, omnibusOf });
  const overall = (column: string) => ({ ...kruskal(column, kw.get(column)!), measure: column });

  it("takes each measure's Kruskal-Wallis q from the board, so the headline names the conditions that differ overall", () => {
    const parts = boardCaveat(wired((c) => overall(c)));
    expect(parts?.head).toBe("The conditions differ overall in share of gel volume, structures found and total length (Kruskal–Wallis, largest q = 0.0076), but no single pair can be resolved at this sample size (every pairwise q ≥ 0.05).");
    expect(parts?.why).toBe("The tests compare 3 samples per condition, so the smallest p any pair can reach before correction is 0.100.");
  });

  it("keeps 'No difference in this run is clear' only when no test across all conditions is clear either", () => {
    expect(boardCaveat(wired(() => undefined))?.head).toBe("No difference in this run is clear (every q ≥ 0.05).");
    expect(boardCaveat(wired((c) => ({ ...overall(c), q: 0.4 })))?.head).toBe("No difference in this run is clear (every q ≥ 0.05).");
  });

  it("draws that headline on the board's bar, never 'every q ≥ 0.05' beside a clear Kruskal-Wallis", () => {
    render(
      <MemoryRouter>
        <BoardBar board={wired((c) => overall(c))} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/The conditions differ overall in share of gel volume, structures found and total length \(Kruskal–Wallis, largest q = 0\.0076\)/)).toBeInTheDocument();
    expect(screen.queryByText(/No difference in this run is clear/)).toBeNull();
  });

  it("says 'Differ overall' in the results list for a measure whose pairs are all unclear but whose Kruskal-Wallis is clear", () => {
    render(
      <ResultList
        board={board({ shown: [SHARE], all: [SHARE], groupsOf: () => conditions as never, testsOf: (c: string) => pairs.filter((t) => t.metric === c), omnibusOf: (c: string) => (c === SHARE.column ? overall(c) : undefined) })}
        onShow={vi.fn()}
      />,
    );
    const row = screen.getByRole("button", { name: /^Share of gel volume/ });
    expect(within(row).getByText("Differ overall")).toBeInTheDocument();
    expect(within(row).queryByText("No clear difference")).toBeNull();
  });
});

describe("D3: a measure switched on for the run is tested, not 'Not tested'", () => {
  const sample = [group("Sample A", [0.4, 0.5, 0.6, 0.7]), group("Sample B", [0.1, 0.12, 0.14, 0.16])];
  const DEAD = metric("dead_coverage", "Dead coverage");

  it("is listed with its verdict under Tested separately, never ranked with the main measures (lead decision 1)", () => {
    const secondary = pair(DEAD.column, "Sample A", "Sample B", 0.03, "secondary");
    const main = pair(SHARE.column, "Sample A", "Sample B", 0.5);
    render(<ResultList board={board({ shown: [DEAD, SHARE], all: [DEAD, SHARE], optedIn: new Set([DEAD.column]), groupsOf: () => sample as never, testsOf: (c: string) => (c === DEAD.column ? [secondary] : [main]) })} onShow={vi.fn()} />);
    const apart = screen.getByRole("list", { name: "Tested separately" });
    const row = within(apart).getByRole("button", { name: /^Dead coverage/ });
    // the heading says it once: the row gives its verdict alone
    expect(within(row).getByText("Higher in A")).toBeInTheDocument();
    expect(screen.getByText("Strongest first")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Share of gel volume/ }).some((b) => !apart.contains(b))).toBe(true);
    expect(screen.queryByText("Not tested")).toBeNull();
    expect(screen.queryByRole("list", { name: "Not tested" })).toBeNull();
  });

  it("is listed as Not tested only when the run wrote no test of it", () => {
    render(<ResultList board={board({ shown: [DEAD, SHARE], all: [DEAD, SHARE], optedIn: new Set([DEAD.column]), groupsOf: () => sample as never, testsOf: (c: string) => (c === SHARE.column ? [pair(SHARE.column, "Sample A", "Sample B", 0.03)] : []) })} onShow={vi.fn()} />);
    expect(within(screen.getByRole("list", { name: "Not tested" })).getByRole("button", { name: /^Dead coverage/ })).toBeInTheDocument();
  });
});

describe("D4: 'Test these N' opens the trend for an ordered series, Compare groups otherwise", () => {
  const course = ["1 day", "2 days", "3 days"].map((n, i) => group(n, [i + 1, i + 2, i + 3]));
  const gels = [group("Gel A", [1, 2, 3]), group("Gel B", [2, 3, 4])];
  const given = () => JSON.parse(screen.getByTestId("dialog").textContent ?? "{}") as { command: string; given: Record<string, unknown> };

  it("opens the stats dialog on the trend, with the untested measures ticked, for conditions that form a time course", () => {
    render(<ResultList board={board({ groupsOf: () => course as never })} onShow={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Test a trend in the 2 untested" }));
    expect(given()).toEqual({ command: "stats", given: { group: "group", metrics: [SHARE.column, COUNT.column], analyses: ["trend"] } });
  });

  it("opens Compare groups, with no trend asked for, for conditions that form no series", () => {
    render(<ResultList board={board({ groupsOf: () => gels as never })} onShow={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Test the 2 untested" }));
    const { given: asked } = given();
    expect(asked.metrics).toEqual([SHARE.column, COUNT.column]);
    expect(asked).not.toHaveProperty("analyses");
  });

  it("offers the board's own trend over every measure from its bar, and asks for it on a click", () => {
    const setTrend = vi.fn();
    render(
      <MemoryRouter>
        <BoardBar board={board({ groupsOf: () => course as never, testsOf: () => [pair(SHARE.column, "1 day", "3 days", 0.3)], setTrend })} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/May form an ordered series: 1 day → 2 days → 3 days/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Test a trend/ }));
    expect(setTrend).toHaveBeenCalledWith(EVERY_MEASURE);
  });

  // Regression (r14 paper T2, time-course walk N1): a trend of other measures (the results list's) read as this offer's
  it("leads to a trend tested before only when it tested the measures the bar's offer ticks", () => {
    const trend = { id: "t1", kind: "stats", label: "Trend: x", status: "succeeded", created: 1, started: 1, finished: 2, source: "/run/per_stack.csv", output_dir: "/run/trend" };
    const bar = () =>
      render(
        <MemoryRouter>
          <BoardBar board={board({ groupsOf: () => course as never, testsOf: (c: string) => (c === SHARE.column ? [pair(SHARE.column, "1 day", "3 days", 0.3)] : []) })} />
        </MemoryRouter>,
      );
    done.jobs = [trend];
    done.runs = [{ path: "/run/trend", tool: "stats", config: { metrics: [COUNT.column] }, files: [] }];
    const { unmount } = bar();
    expect(screen.queryByRole("link", { name: /^See the trend tested/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Test a trend/ })).toBeInTheDocument();
    unmount();
    done.runs = [{ path: "/run/trend", tool: "stats", config: { metrics: [SHARE.column] }, files: [] }];
    bar();
    expect(screen.getByRole("link", { name: /^See the trend tested/ })).toBeInTheDocument();
    done.jobs = [];
    done.runs = [];
  });

  // r15 timecourse N1: after its trend ran, the results list still offered "Test a trend in the 2 untested" alone
  it("leads from the results list to the trend of the untested once tested, and offers it again quietly", () => {
    const trend = { id: "t2", kind: "stats", label: "Trend: x", status: "succeeded", created: 1, started: 1, finished: 2, source: "/run/per_stack.csv", output_dir: "/run/trend2" };
    done.jobs = [trend];
    done.runs = [{ path: "/run/trend2", tool: "stats", config: { metrics: [SHARE.column, COUNT.column] }, files: [] }];
    render(
      <MemoryRouter>
        <ResultList board={board({ groupsOf: () => course as never })} onShow={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /^See the trend tested/ })).toHaveAttribute("href", expect.stringContaining("t2"));
    expect(screen.getByRole("button", { name: "Test again" })).toBeInTheDocument();
    done.jobs = [];
    done.runs = [];
  });
});
