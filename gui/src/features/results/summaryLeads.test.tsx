// Release regressions of the Summary of a table command's run (review rounds 9 to 11): each test fails if its bug returns.
//   D2  paper r9 H1: a folder scored in several conditions (a crowding series) had no per-condition F1 view, and its headline pooled the levels
//   D6  walk r10 H2: Compare groups on a table, with its omnibus.csv: the Summary said "No clear difference" while Kruskal-Wallis q < 0.05

import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { CommandOutput, Run, RunFile, Table } from "@/api/types";
import { TEST_CATALOG } from "@/test/catalog";
import served from "@/test/commandOutputs.json";
import { CommandSummary } from "./CommandSummary";

const TABLES: Record<string, Table> = {};
const JOBS: { output_dir: string }[] = [];
const RUNS: Record<string, Run> = {};
const OUTPUTS: Record<string, CommandOutput[]> = {
  validate: [
    { file: "scores.csv", title: "Scores of each image", analysis: null },
    { file: "ap.csv", title: "Average precision", analysis: null },
    { file: "summary.csv", title: "Scores by condition", analysis: null },
    { file: "extra.csv", title: "Extra", analysis: null },
    { file: "paired.csv", title: "Paired", analysis: null },
  ],
  // a join's as the server serves them (commandOutputs.json is pinned to `GET /api/commands` by tests/test_gui_commands.py)
  join: served.join as CommandOutput[],
  stats: [
    { file: "pairwise.csv", title: "Pairwise comparisons", analysis: "pairs" },
    { file: "omnibus.csv", title: "Across all conditions", analysis: "pairs" },
  ],
};

vi.mock("@/api/hooks", async (orig) => ({
  ...(await orig<typeof import("@/api/hooks")>()),
  useAnalyses: () => ({ data: TEST_CATALOG, isPending: false }),
  useCommandCatalog: () => ({ data: Object.entries(OUTPUTS).map(([id, outputs]) => ({ id, outputs })), isPending: false }),
  useCommandOutputs: (id: string) => (OUTPUTS[id] ?? []).map((o) => o.file),
  useJobs: () => ({ data: JOBS, isPending: false }),
  useRun: (path: string | null) => ({ data: path ? RUNS[path] : undefined, isPending: false }),
  useTable: (path: string | null) => ({ data: path ? TABLES[path] : undefined, isPending: !path ? false : !TABLES[path], isError: false, error: null }),
}));

const file = (name: string): RunFile => ({ name, path: `/run/${name}`, kind: "table", size: 100 });
const table = (columns: string[], rows: Table["rows"]): Table => ({ columns, rows, truncated: false });

function summary(run: Partial<Run> & { tool: string; config: Record<string, unknown> }, tool: "stats" | "validate" | "join") {
  render(
    <MemoryRouter>
      <CommandSummary run={{ path: "/run", truncated: false, files: [], ...run } as Run} tool={tool} />
    </MemoryRouter>,
  );
}

describe("D2: a folder scored in several conditions leads with each condition's F1, in the conditions' order", () => {
  // a crowding series: four overlap levels, listed out of order in the table; 'all' is the pooled score over every image
  const SUMMARY = table("condition measure n_images mean ci_low ci_high ci_note".split(" "), [
    ["all", "f1", 8, 0.472, 0.261, 0.693, ""],
    ["all", "dice", 8, 0.6, 0.5, 0.7, ""],
    ["Level 3", "f1", 2, 0.151, null, null, "no interval: fewer than 5 images"],
    ["Level 1", "f1", 2, 0.883, null, null, "no interval: fewer than 5 images"],
    ["Level 1", "dice", 2, 0.9, null, null, "no interval: fewer than 5 images"],
    ["Level 2", "f1", 2, 0.4, null, null, "no interval: fewer than 5 images"],
    ["Level 2", "dice", 2, 0.7, null, null, "no interval: fewer than 5 images"],
    ["Level 3", "dice", 2, 0.5, null, null, "no interval: fewer than 5 images"],
  ]);
  const PER_IMAGE = table(["pred", "truth", "condition", "iou_threshold", "dice", "f1"], [["a.tif", "a_t.tif", "Level 1", 0.5, 0.9, 0.883]]);
  const scored = (config: Record<string, unknown>) => ({ tool: "validate", config: { iou: 0.5, ...config }, files: [file("scores.csv"), file("summary.csv")] });

  it("says each condition's F1 in the order of the run that was scored, then the pooled F1 after them", () => {
    TABLES["/run/scores.csv"] = PER_IMAGE;
    TABLES["/run/summary.csv"] = SUMMARY;
    JOBS.splice(0, JOBS.length, { output_dir: "/runs/crowd" });
    RUNS["/runs/crowd"] = { path: "/runs/crowd", tool: "quant2d", files: [], config: { resolved: { groups: [{ name: "Level 1" }, { name: "Level 2" }, { name: "Level 3" }] } } };
    summary(scored({ pred: "/runs/crowd" }), "validate");
    expect(screen.getByText("F1 by condition, in order, at an overlap of 0.5: Level 1 0.883, Level 2 0.400 and Level 3 0.151. F1 falls at every step, from 0.883 (Level 1) to 0.151 (Level 3); this describes the scores and is not a test of a trend.")).toBeInTheDocument();
    // the pooled score is said after the conditions', labelled as pooled, never as the headline
    expect(screen.getByText("Over every image together: F1 0.472 (95% CI 0.261 to 0.693) over 8 images at an overlap of 0.5; Dice 0.600 (0.500 to 0.700).")).toBeInTheDocument();
  });

  it("draws an F1 chart and a Dice chart with one dot a condition, and offers a trend across the conditions", () => {
    TABLES["/run/scores.csv"] = PER_IMAGE;
    TABLES["/run/summary.csv"] = SUMMARY;
    summary(scored({}), "validate");
    const figure = (title: string) => screen.getAllByRole("figure").find((f) => within(f).queryByText(title) !== null);
    expect(within(figure("F1 by condition")!).getByRole("img", { name: /^F1 by condition\. Level 3: 0\.151, n = 2.*Level 1: 0\.883, n = 2.*Level 2: 0\.400, n = 2/ })).toBeInTheDocument();
    expect(figure("Dice by condition")).toBeDefined();
    expect(screen.getByRole("button", { name: "Test a trend across the conditions…" })).toBeInTheDocument();
  });

  it("keeps the pooled score as the answer for a folder scored as one condition", () => {
    TABLES["/run/scores.csv"] = PER_IMAGE;
    TABLES["/run/summary.csv"] = table("condition measure n_images mean ci_low ci_high ci_note".split(" "), [
      ["all", "dice", 4, 0.9, 0.85, 0.95, ""],
      ["all", "f1", 4, 0.896, 0.872, 0.915, ""],
    ]);
    summary(scored({}), "validate");
    expect(screen.getByText("F1 0.896 (95% CI 0.872 to 0.915) over 4 images at an overlap of 0.5; Dice 0.900 (0.850 to 0.950).")).toBeInTheDocument();
    expect(screen.queryByText(/F1 by condition, in order/)).toBeNull();
  });
});

describe("N7: a chart's key names the interval only when one is drawn (r29 real-data N7)", () => {
  const PER_IMAGE = table(["pred", "truth", "iou_threshold", "dice", "f1"], [["a.tif", "a_t.tif", 0.5, 0.9, 0.883]]);
  const PAIRED = (low: number | null, high: number | null) =>
    table("measure n_images mean_difference ci_low ci_high p_value ci_note".split(" "), [["f1", 3, 0.05, low, high, 0.25, low === null ? "no interval: fewer than 5 images" : ""]]);
  const paired = { tool: "validate", config: { iou: 0.5, against: "/runs/other" }, files: [file("scores.csv"), file("paired.csv")] };
  const keyOf = (title: string) => within(screen.getAllByRole("figure").find((f) => within(f).queryByText(title) !== null)!).getByRole("list", { name: "Key" });

  it("leaves the interval out of the key of a paired difference that has none", () => {
    TABLES["/run/scores.csv"] = PER_IMAGE;
    TABLES["/run/paired.csv"] = PAIRED(null, null);
    summary(paired, "validate");
    expect(keyOf("Difference from the other segmentation")).toHaveTextContent(/^Mean difference$/i);
  });

  it("names the interval in the key of a paired difference that draws one", () => {
    TABLES["/run/scores.csv"] = PER_IMAGE;
    TABLES["/run/paired.csv"] = PAIRED(-0.1, 0.2);
    summary(paired, "validate");
    expect(keyOf("Difference from the other segmentation")).toHaveTextContent("95% confidence interval");
  });
});

describe("D6: the Summary of Compare groups on a table leads with the test across all groups when it says more", () => {
  const PAIRS = table(
    ["metric", "group_a", "group_b", "n_a", "n_b", "cliffs_delta", "p", "q", "test", "correction", "reason"],
    [
      ["area_um2", "1", "3", 3, 3, -1, 0.1, 0.12, "Mann-Whitney U, two-sided", "Benjamini-Hochberg FDR across 3 pairs", ""],
      ["area_um2", "1", "2", 3, 3, -0.8, 0.2, 0.3, "Mann-Whitney U, two-sided", "Benjamini-Hochberg FDR across 3 pairs", ""],
      ["area_um2", "2", "3", 3, 3, -0.6, 0.3, 0.4, "Mann-Whitney U, two-sided", "Benjamini-Hochberg FDR across 3 pairs", ""],
    ],
  );
  const OMNIBUS = (q: number) => table(["metric", "n", "n_groups", "h", "df", "p", "q", "p_method", "test", "correction", "reason"], [["area_um2", 9, 3, 7.2, 2, q, q, "exact", "Kruskal-Wallis H", "Benjamini-Hochberg FDR across 1 measures", ""]]);
  const run = { tool: "stats", config: { table: "/data/per_stack.csv", group: "group", analyses: ["pairs"], metrics: ["area_um2"], groups: ["1", "2", "3"] }, files: [file("pairwise.csv"), file("omnibus.csv")] };

  it("says the groups differ overall, and that no single pair can be resolved, when the Kruskal-Wallis q is below 0.05", () => {
    TABLES["/run/pairwise.csv"] = PAIRS;
    TABLES["/run/omnibus.csv"] = OMNIBUS(0.004);
    summary(run, "stats");
    expect(screen.getByText(/^The groups differ overall in .*\(Kruskal–Wallis q = 0\.004\), but no single pair can be resolved \(every pairwise q ≥ 0\.05; the closest: /)).toBeInTheDocument();
    expect(screen.queryByText(/^No clear difference/)).toBeNull();
  });

  it("says no difference is clear, beside the Kruskal-Wallis result, when it is not clear either", () => {
    TABLES["/run/pairwise.csv"] = PAIRS;
    TABLES["/run/omnibus.csv"] = OMNIBUS(0.2);
    summary(run, "stats");
    expect(screen.getByText(/^No clear difference \(every q ≥ 0\.05; the closest: .*\)\. Kruskal–Wallis across all groups: none clear\.$/)).toBeInTheDocument();
  });
});

describe("a join's Summary says what the join made", () => {
  const JOINED_FILE = served.join[0]!.file;
  const FIRST = table(["group", "stack", "count"], [["A", "s1", 4], ["A", "s2", 6]]);
  const JOINED = table(["group", "stack", "count", "manual_count", "notes"], [["A", "s1", 4, 5, "ok"]]);
  const joinRun = (config: Record<string, unknown>) => ({ tool: "join", config: { table: "/data/per_stack.csv", rows_matched: 13, rows_unmatched: 2, ...config }, files: [file(JOINED_FILE)] });

  it("says the rows matched and left out and the columns added, never that there are no figures", () => {
    TABLES["/data/per_stack.csv"] = FIRST;
    TABLES[`/run/${JOINED_FILE}`] = JOINED;
    summary(joinRun({}), "join");
    expect(screen.getByText("Matched 13 rows; 2 rows without a match were left out.")).toBeInTheDocument();
    expect(screen.getByText("Added the columns manual_count and notes.")).toBeInTheDocument();
    expect(screen.queryByText("No figures here")).toBeNull();
  });

  it("says when no row was left out, and still says the matches when the first table cannot be read", () => {
    delete TABLES["/data/per_stack.csv"];
    TABLES[`/run/${JOINED_FILE}`] = JOINED;
    summary(joinRun({ rows_matched: 1, rows_unmatched: 0 }), "join");
    expect(screen.getByText("Matched 1 row; no row was left out for lack of a match.")).toBeInTheDocument();
    expect(screen.queryByText(/^Added the/)).toBeNull();
  });
});
