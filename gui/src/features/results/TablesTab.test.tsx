import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { RunFile, Table } from "@/api/types";
import { TablesTab } from "./TablesTab";

// The commands run on whatever path they are given; show it instead of opening a dialog.
vi.mock("@/features/commands/TableActions", () => ({
  TableActions: ({ path }: { path: string }) => <span data-testid="actions">{path}</span>,
}));

const table: Table = { columns: ["metric", "q"], rows: [["volume_fraction", 0.09]], truncated: false };
vi.mock("@/api/hooks", () => ({
  useTable: () => ({ data: table, isPending: false, isError: false, error: null }),
}));

const file = (name: string): RunFile => ({ name, path: `/run/${name}`, kind: "table", size: 100 });

describe("TablesTab", () => {
  it("runs Compare groups, Plan sample size and Make a figure on the per-sample table, whichever table is open", async () => {
    render(<TablesTab files={[file("contrasts.csv"), file("domains_per_stack.csv")]} tool="domains" />);
    expect(screen.getByTestId("actions")).toHaveTextContent("/run/domains_per_stack.csv");
    await userEvent.click(screen.getByRole("button", { name: /^domains_per_stack\.csv/ }));
    expect(screen.getByTestId("actions")).toHaveTextContent("/run/domains_per_stack.csv");
  });

  it("offers no commands when the run has no per-sample table", () => {
    render(<TablesTab files={[file("pairwise.csv")]} tool={null} />);
    expect(screen.queryByTestId("actions")).toBeNull();
  });
});
