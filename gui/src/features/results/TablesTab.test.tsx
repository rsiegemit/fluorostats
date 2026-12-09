import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { RunFile, Table } from "@/api/types";
import { commandTarget, isGroupable, isResultsTable } from "./tableModel";
import { TablesTab } from "./TablesTab";

// The commands run on whatever path they are given; show it instead of opening a dialog.
vi.mock("@/features/commands/TableActions", () => ({
  TableActions: ({ path }: { path: string }) => <span data-testid="actions">{path}</span>,
}));

const contrasts: Table = { columns: ["metric", "group_a", "group_b", "cliffs_delta", "q"], rows: [["volume_fraction", "Control", "Treated", 1, 0.09]], truncated: false };
const perStack: Table = { columns: ["group", "stack", "volume_fraction"], rows: [["Control", "c1", 0.1], ["Control", "c2", 0.2], ["Treated", "t1", 0.3]], truncated: false };
const perObject: Table = { columns: ["group", "stack", "label", "eq_diameter_um"], rows: [["Control", "c1", 1, 30], ["Control", "c1", 2, 31], ["Treated", "t1", 1, 40]], truncated: false };
const summary: Table = { columns: ["group", "metric", "mean", "sem"], rows: [["Control", "volume_fraction", 0.15, 0.05], ["Treated", "volume_fraction", 0.3, 0]], truncated: false };
const TABLES: Record<string, Table> = { "/run/contrasts.csv": contrasts, "/run/domains_per_stack.csv": perStack, "/run/domains_per_domain.csv": perObject, "/run/pairwise.csv": contrasts, "/run/domains_group_summary.csv": summary };
vi.mock("@/api/hooks", () => ({
  useTable: (path: string) => ({ data: TABLES[path], isPending: false, isError: false, error: null }),
}));

const file = (name: string): RunFile => ({ name, path: `/run/${name}`, kind: "table", size: 100 });
const open = (name: RegExp) => userEvent.click(screen.getByRole("button", { name }));

describe("TablesTab", () => {
  it("runs Compare groups, Plan sample size and Make a figure on the per-sample table while a table of test results is open", () => {
    render(<TablesTab files={[file("contrasts.csv"), file("domains_per_stack.csv")]} tool="domains" />);
    expect(screen.getByTestId("actions")).toHaveTextContent("/run/domains_per_stack.csv");
  });

  it("runs them on the open table when it has a row per sample or object and groups to compare", async () => {
    render(<TablesTab files={[file("domains_per_stack.csv"), file("domains_per_domain.csv"), file("domains_group_summary.csv")]} tool="domains" />);
    expect(screen.getByTestId("actions")).toHaveTextContent("/run/domains_per_stack.csv");
    await open(/^domains_per_domain\.csv/);
    expect(screen.getByTestId("actions")).toHaveTextContent("/run/domains_per_domain.csv");
    await open(/^domains_group_summary\.csv/);
    expect(screen.getByTestId("actions")).toHaveTextContent("/run/domains_per_stack.csv");
  });

  it("works on a run with no per-sample table, and offers nothing when no table can be compared", async () => {
    render(<TablesTab files={[file("domains_per_domain.csv"), file("pairwise.csv")]} tool={null} />);
    expect(screen.getByTestId("actions")).toHaveTextContent("/run/domains_per_domain.csv");
    await open(/^pairwise\.csv/);
    expect(screen.queryByTestId("actions")).toBeNull();
  });
});

describe("which tables can be compared", () => {
  it("knows test results and summaries by name or by their columns", () => {
    expect(isResultsTable("contrasts.csv", perStack)).toBe(true);
    expect(isResultsTable("domains_group_summary.csv", perStack)).toBe(true);
    expect(isResultsTable("my.csv", contrasts)).toBe(true);
    expect(isResultsTable("domains_per_stack.csv", perStack)).toBe(false);
  });

  it("needs a column of repeated group names and a numeric column", () => {
    expect(isGroupable(perStack)).toBe(true);
    expect(isGroupable({ columns: ["stack", "v"], rows: [["a", 1], ["b", 2]], truncated: false })).toBe(false);
    expect(isGroupable({ columns: ["group", "note"], rows: [["a", "x"], ["a", "y"]], truncated: false })).toBe(false);
    expect(commandTarget({ path: "/x.csv", name: "x.csv" }, { columns: ["v"], rows: [[1]], truncated: false }, null)).toBeNull();
  });
});
