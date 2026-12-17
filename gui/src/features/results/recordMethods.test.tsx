// Release regressions of a run's Record tab, its Methods paragraph (review rounds 9 to 11): each test fails if its bug returns.
//   D1  paper r9 H2: Methods omitted the Kruskal-Wallis test across all conditions
//   D5  walk r10 H3: an opened run's Methods claimed tests the run never saved (its contrasts.csv held a header alone)
//   D6  walk r10 H2: a Compare groups run's Methods omitted the Kruskal-Wallis test its pairs analysis adds

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Run, RunFile, Table } from "@/api/types";
import { TEST_CATALOG } from "@/test/catalog";
import { RecordTab } from "./RecordTab";

const TABLES: Record<string, Table> = {};
// the served catalog keeps the names of the measures an analysis tests, which the test catalog leaves out
const CATALOG = TEST_CATALOG.map((a) => ({ ...a, tested_metrics: a.id === "depth" ? ["auc_normalized", "lambda_um"] : (a.tested_metrics ?? []) }));

vi.mock("@/api/hooks", async (orig) => ({
  ...(await orig<typeof import("@/api/hooks")>()),
  useAnalyses: () => ({ data: CATALOG, isPending: false }),
  useCommandCatalog: () => ({ data: [], isPending: false }),
  useJobs: () => ({ data: [], isPending: false }),
  useRun: () => ({ data: undefined, isPending: false }),
  useTable: (path: string | null) => ({ data: path ? TABLES[path] : undefined, isPending: false, isError: false, error: null }),
}));

const env = { python: "3.13.5", packages: { fluorostats: "0.9.1" } };
const file = (name: string): RunFile => ({ name, path: `/run/${name}`, kind: "table", size: 100 });
const table = (columns: string[], rows: Table["rows"]): Table => ({ columns, rows, truncated: false });
const stacks = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `${i + 1}`, path: `/d/s${i}` }));

/** A finished depth run of three conditions, two stacks each, as the record of an opened results folder holds it. */
const depth = {
  tool: "depth",
  status: "complete",
  manifest: "/exp/manifest.json",
  resolved: {
    title: "Gel penetration",
    signal_label: "Dextran",
    channel: 0,
    reducer: "mean",
    n_surface: 3,
    auc_windows_um: [[0, 100], [0, 200], "full"],
    output_dir: "/exp/results",
    surface: "detect",
    fit_offset: false,
    fit_r2_threshold: 0.85,
    groups: ["A", "B", "C"].map((name) => ({ name, background: "/d/blank.oib", stacks: stacks(2) })),
  },
  files_read: { stacks: ["/d/s0", "/d/s1"], backgrounds: ["/d/blank.oib"], output_dir: "/exp/results" },
  _environment: env,
};

const CONTRAST_HEAD = ["metric", "window", "group_a", "group_b", "n_a", "n_b", "cliffs_delta", "p", "q", "test", "correction", "reason"];

function methods(run: Partial<Run> & { config: Record<string, unknown>; tool: string }): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RecordTab run={{ path: "/run", files: [], truncated: false, ...run } as Run} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // the paragraph is the Methods section's parts, read as one (a note on reading it follows them)
  const parts = [...screen.getByRole("region", { name: "Methods paragraph" }).querySelectorAll("p")];
  return parts.slice(0, -1).map((p) => p.textContent ?? "").join(" ");
}

describe("D5: Methods says which tests the run saved", () => {
  it("says no test was saved when the run's comparisons table holds a header alone, never the tests the analysis would run", () => {
    TABLES["/run/contrasts.csv"] = table(CONTRAST_HEAD, []);
    const text = methods({ tool: "depth", config: depth, files: [file("contrasts.csv")] });
    expect(text).toContain("No pair of conditions was tested: the run saved no tests (its table of comparisons is empty), so no p-value is reported.");
    expect(text).not.toContain("Mann–Whitney");
    expect(text).not.toContain("compared with");
  });

  it("names the test the run's comparisons record when it holds tests", () => {
    const row = ["auc_normalized", "0_100um", "A", "B", 2, 2, 1, 0.33, 0.33, "Mann-Whitney U, two-sided", "Benjamini-Hochberg FDR across 3 window x group-pair tests", ""];
    TABLES["/run/contrasts.csv"] = table(CONTRAST_HEAD, [row, row, row]);
    const text = methods({ tool: "depth", config: depth, files: [file("contrasts.csv")] });
    expect(text).toContain("compared with two-sided Mann–Whitney U tests");
    expect(text).not.toContain("saved no tests");
  });
});

describe("D1: Methods names the Kruskal-Wallis test an image run saved across all its conditions", () => {
  const quant = { tool: "quant3d", input_dir: "/d", threshold: "otsu", status: "complete", _environment: env };
  const KW = "Kruskal-Wallis H, tie-corrected (permutation p: 100,000 random arrangements, seed 0)";
  const head = ["metric", "n", "n_groups", "h", "df", "p", "q", "p_method", "test", "correction", "reason"];

  it("describes it, with its correction across the measures, when the run wrote an omnibus table", () => {
    TABLES["/run/plots/omnibus.csv"] = table(head, [["volume_fraction", 12, 4, 9, 3, 0.001, 0.002, "permutation", KW, "Benjamini-Hochberg FDR across 2 measures", ""], ["n_components", 12, 4, 7, 3, 0.01, 0.02, "permutation", KW, "Benjamini-Hochberg FDR across 2 measures", ""]]);
    const text = methods({ tool: "quant3d", config: quant, files: [{ ...file("omnibus.csv"), path: "/run/plots/omnibus.csv", name: "plots/omnibus.csv" }] });
    expect(text).toContain("Across all conditions at once, two measures were also tested with a tie-corrected Kruskal–Wallis H test");
    expect(text).toContain("Benjamini–Hochberg false-discovery-rate correction across these measures");
  });

  it("says nothing of it for a run that wrote no omnibus table", () => {
    expect(methods({ tool: "quant3d", config: quant, files: [] })).not.toMatch(/Kruskal/);
  });
});

describe("D6: a Compare groups run's Methods adds the Kruskal-Wallis test its pairs analysis writes with three or more groups", () => {
  const stats = (groups: string[]) => ({ tool: "stats", table: "/runs/r/per_stack.csv", group: "group", metrics: ["volume_fraction"], analyses: ["pairs"], groups, rows_used: 12, status: "complete", _environment: env });

  it("describes the Kruskal-Wallis test beside the pairs for three groups", () => {
    const text = methods({ tool: "stats", config: stats(["A", "B", "C"]) });
    expect(text).toContain("two-sided Mann–Whitney U tests between every pair of groups");
    expect(text).toContain("a Kruskal–Wallis test of each measure across all the groups at once");
  });

  it("names no Kruskal-Wallis test for two groups, which have only a pair", () => {
    expect(methods({ tool: "stats", config: stats(["A", "B"]) })).not.toMatch(/Kruskal/);
  });
});
