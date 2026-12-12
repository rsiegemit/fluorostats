import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Entry, Table } from "@/api/types";
import { firstPresent, guessGroupColumn } from "./commandModel";
import { isWorkFile, showsTables } from "@/features/library/libraryModel";
import { TableDialog, TablePage, tableProblem } from "./TableActions";

describe("a table nothing can be run on", () => {
  // Regression (ood M5): empty, text-only and group-less tables opened with every tool on, then failed with raw errors
  it("says why, and leaves on only what can run (adding another table's columns)", () => {
    expect(tableProblem({ columns: [], rows: [], truncated: false })).toEqual({ why: expect.stringMatching(/^This table is empty/), join: false });
    const text: Table = { columns: ["name", "note"], rows: [["a", "x"], ["b", "y"]], truncated: false };
    expect(tableProblem(text)).toEqual({ why: expect.stringMatching(/^This table has no column of numbers/), join: true });
    const lone: Table = { columns: ["value"], rows: [[1], [2], [3]], truncated: false };
    expect(tableProblem(lone)?.why).toMatch(/^This table has no column naming each row's group/);
    expect(tableProblem(de)).toBeNull();
  });
});
import { TOOLS } from "@/features/results/board/tools";

const de: Table = {
  columns: ["Probe", "Gruppe", "Fläche [µm²]", "Zellzahl"],
  rows: [
    ["K1", "Kontrolle", 89.25, 55],
    ["K2", "Kontrolle", 106.18, 46],
    ["B1", "Behandelt", 120.5, 60],
    ["B2", "Behandelt", 130.1, 58],
  ],
  truncated: false,
  total: 4,
};

const { table } = vi.hoisted(() => ({ table: { data: undefined as Table | undefined, isError: false, error: null as Error | null } }));
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useTable: () => table }));
vi.mock("./CommandDialog", () => ({ CommandDialog: ({ command, given }: { command: string; given?: unknown }) => <p data-testid="command">{`${command} ${JSON.stringify(given ?? null)}`}</p> }));

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const entry = (name: string, kind: Entry["kind"] = "other") => ({ name, path: `/d/${name}`, kind, size: 1, modified: 0 }) as Entry;

describe("a table written elsewhere", () => {
  it("takes its groups from a column named like one, in any case or language, else guesses the likeliest and says so", () => {
    expect(firstPresent(["group", "condition"], ["Sample ID", "Condition", "Area"])).toBe("Condition");
    expect(firstPresent(["group", "gruppe"], ["Probe", " Gruppe "])).toBe(" Gruppe ");
    expect(firstPresent(["group"], ["well", "signal"])).toBeNull();
    // the column whose values repeat, not the sample names (all distinct) nor a number
    expect(guessGroupColumn(de)).toBe("Gruppe");
    expect(guessGroupColumn({ ...de, columns: ["a", "b", "c", "d"], rows: de.rows.map((r) => [r[0]!, r[0]!, r[2]!, r[3]!]) })).toBeNull();
  });

  it("is listed in a folder of tables, and a folder of stacks still lists only its stacks", () => {
    const tables = [entry("measurements_de.csv"), entry("measurements_tab.tsv"), entry("notes.txt")];
    expect(showsTables(tables, false)).toBe(true);
    expect(tables.filter((e) => isWorkFile(e, true)).map((e) => e.name)).toEqual(["measurements_de.csv", "measurements_tab.tsv"]);
    const stacks = [entry("s1.tif", "volume"), entry("export.csv")];
    expect(showsTables(stacks, false)).toBe(false);
    expect(showsTables(stacks, true)).toBe(true); // a run's tables
    // a folder of results: tables beside figures, sub-folders and a note are listed, not hidden behind "other files"
    const results = [entry("per_tube.csv"), entry("overview.png", "image"), entry("final", "folder"), entry("FINDINGS.md")];
    expect(showsTables(results, false)).toBe(true);
    // a downloads folder: an exported CSV beside PDFs and archives stays out of the way
    expect(showsTables([entry("export.csv"), entry("paper.pdf"), entry("photo.png", "image")], false)).toBe(false);
  });

  it("opens as it was read, its first rows shown, then Compare, Trend or Figure on it", async () => {
    table.data = de;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TableDialog path="/d/measurements_de.csv" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("4 rows and 4 columns:")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Fläche [µm²]" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(5);
    await userEvent.click(screen.getByRole("button", { name: `${TOOLS.trend.name}…` }));
    expect(screen.getByTestId("command").textContent).toBe('stats {"analyses":["trend"]}');
  });

  it("says so when it cannot be read, offering nothing to run on it", () => {
    table.data = undefined;
    table.isError = true;
    table.error = new Error("cannot read x.csv: [Errno 13] Permission denied");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TableDialog path="/d/x.csv" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("x.csv could not be read.")).toBeTruthy();
    expect(screen.getByRole("button", { name: `${TOOLS.compare.name}…` })).toBeDisabled();
  });
});

describe("a table opened on its own page", () => {
  it("is a page, not a dialog: its name, every row it read, what to run on it, and a way back", async () => {
    const rows = Array.from({ length: 20 }, (_, i) => [`S${i + 1}`, i % 2 ? "Kontrolle" : "Behandelt", 100 + i, 50 + i]);
    table.data = { ...de, rows, total: 20 };
    table.isError = false;
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TablePage path="/d/measurements_de.csv" onClose={onClose} />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "measurements_de.csv" })).toBeTruthy();
    expect(screen.getByText("20 rows and 4 columns")).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(21);
    await userEvent.click(screen.getByRole("button", { name: `${TOOLS.compare.name}…` }));
    expect(screen.getByTestId("command").textContent).toBe("stats null");
    // the page stays under the command's dialog
    expect(screen.getByRole("heading", { level: 1, name: "measurements_de.csv" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Close the table" }));
    expect(onClose).toHaveBeenCalled();
  });
});
