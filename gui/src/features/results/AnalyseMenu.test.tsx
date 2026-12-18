import { fireEvent, render, screen } from "@testing-library/react";
import type { Table } from "@/api/types";
import { AnalyseMenu, tooFewForTrend } from "./AnalyseMenu";

vi.mock("@/features/commands/CommandDialog", () => ({ CommandDialog: ({ command, browseFrom }: { command: string; browseFrom?: string }) => <p data-testid="dialog">{`${command} ${browseFrom}`}</p> }));
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useRoots: () => ({ data: { roots: ["/data"] } }) }));

const table = (groups: string[]): Table => ({ columns: ["group", "stack", "v"], rows: groups.map((g, i) => [g, `s${i}`, i]), truncated: false });
const file = { path: "/run/per_stack.csv", name: "per_stack.csv" };

describe("the Analyse menu's trend (r14 walk-3 R13-14)", () => {
  it("is not offered across fewer than three conditions, and says why", () => {
    render(<AnalyseMenu file={file} table={table(["Day 1", "Day 1", "Day 5"])} target={file.path} charting={false} onChart={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Analyse" }));
    expect(screen.getByRole("menuitem", { name: "Test a trend (needs 3 or more conditions)" })).toBeDisabled();
  });

  it("is offered across three, and counts a run's conditions when the commands run on its own table", () => {
    expect(tooFewForTrend(3)).toBeNull();
    expect(tooFewForTrend(null)).toBeNull();
    expect(tooFewForTrend(2)).toBe("Test a trend (needs 3 or more conditions)");
    render(<AnalyseMenu file={{ path: "/run/summary.csv", name: "summary.csv" }} table={table(["a"])} target="/run/per_stack.csv" run={{ path: "/run", control: null, order: ["A", "B", "C"] }} charting={false} onChart={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Analyse" }));
    expect(screen.getByRole("menuitem", { name: "Test a trend…" })).not.toBeDisabled();
  });
});

describe("where another table is chosen from", () => {
  it("opens beside the data folder the run read, not on the first folder the app allows", () => {
    render(<AnalyseMenu file={file} table={table(["a", "b", "c"])} target={file.path} run={{ path: "/runs/r1", control: null, read: "/data/set/cells" }} charting={false} onChart={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Analyse" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Add another table's columns…" }));
    expect(screen.getByTestId("dialog")).toHaveTextContent("join /data/set");
  });
});
