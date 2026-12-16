import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Entry, Table } from "@/api/types";
import { firstPresent, guessGroupColumn } from "./commandModel";
import { isWorkFile, showsTables } from "@/features/library/libraryModel";
import { TABLE_COMMANDS, TablePage, tableProblem } from "./TableActions";

describe("a table nothing can be run on", () => {
  // Regression (ood M5): empty, text-only and group-less tables opened with every tool on, then failed with raw errors
  it("says why, and leaves on only what can run (adding another table's columns)", () => {
    expect(tableProblem({ columns: [], rows: [], truncated: false })).toEqual({ why: expect.stringMatching(/^This table is empty/), allowed: new Set() });
    const text: Table = { columns: ["name", "note"], rows: [["a", "x"], ["b", "y"]], truncated: false };
    expect(tableProblem(text)).toEqual({ why: expect.stringMatching(/^This table has no column of numbers/), allowed: new Set(["join"]) });
    // (measured values: 1, 2, 3 in row order would number the rows, an id)
    const lone: Table = { columns: ["value"], rows: [[1.4], [2.7], [0.9]], truncated: false };
    expect(tableProblem(lone)).toEqual({ why: expect.stringMatching(/^No column names each row's group.*Add another table's columns that name them\.$/), allowed: new Set(["join"]) });
    expect(tableProblem(de3)).toBeNull();
  });
});

// Regression (r13 paper R1): a table with no group column switched off every tool but the join, Agreement too
describe("each table tool asks only what it needs of the table", () => {
  // one row per image, one column per method: a method comparison has no groups
  const methods: Table = {
    columns: ["image", "reference", "method_a", "method_b"],
    rows: [
      ["img01", 0.12, 0.13, 0.2],
      ["img02", 0.31, 0.29, 0.4],
      ["img03", 0.07, 0.08, 0.1],
      ["img04", 0.55, 0.52, 0.61],
    ],
    truncated: false,
  };
  const on = (t: Table) => {
    const problem = tableProblem(t);
    return TABLE_COMMANDS.filter((c) => !problem || problem.allowed.has(c.key)).map((c) => c.key);
  };

  it("Agree with another measure needs two measures of the same rows, and no groups", () => {
    expect(on(methods)).toEqual(["agreement", "join"]);
    expect(tableProblem(methods)?.why).toMatch(/can still be checked with Agree with another measure/);
    // one measure alone has nothing to agree with
    expect(on({ ...methods, columns: ["image", "reference"], rows: methods.rows.map((r) => r.slice(0, 2)) })).toEqual(["join"]);
  });

  it("Compare, Trend, Plan and a per-sample figure need a column naming each row's group", () => {
    const grouped: Table = { ...methods, columns: ["group", ...methods.columns], rows: methods.rows.map((r, i) => [i < 2 ? "A" : "B", ...r]) };
    // two groups are no trend (r15 paper G7)
    expect(on(grouped)).toEqual(["compare", "figure", "power", "agreement", "join"]);
    expect(on({ ...grouped, rows: methods.rows.map((r, i) => [["A", "A", "B", "C"][i]!, ...r]) })).toEqual(["compare", "trend", "figure", "power", "agreement", "join"]);
    // with groups but one measure, everything except the agreement of two
    expect(on({ ...de3, columns: de3.columns.slice(0, 3), rows: de3.rows.map((r) => r.slice(0, 3)) })).toEqual(["compare", "trend", "figure", "power", "join"]);
  });

  it("Add another table's columns needs only rows (the shared key is chosen with the other table)", () => {
    expect(on({ columns: ["name"], rows: [["a"]], truncated: false })).toEqual(["join"]);
    expect(on({ columns: ["name"], rows: [], truncated: false })).toEqual([]);
  });

  // Regression (r14 paper R2): a grouped table with one measure was told it had no group column
  describe("a grouped table with one measure", () => {
    const grouped = (groups: number, per: number): Table => ({
      columns: ["condition", "area"],
      rows: Array.from({ length: groups * per }, (_, i) => [`g${Math.floor(i / per) + 1}`, 10 + ((i * 7) % 13) + i / 100]),
      truncated: false,
    });

    it.each([
      [2, 4, ["compare", "figure", "power", "join"]],
      [30, 3, ["compare", "trend", "figure", "power", "join"]],
    ])("%i groups × %i rows: everything but the agreement of two (and a trend of two groups), and no notice", (groups, per, tools) => {
      const problem = tableProblem(grouped(groups, per));
      expect(problem?.why).toBe("");
      expect(on(grouped(groups, per))).toEqual(tools);
    });

    it("greys a trend on two groups with its dialog's reason (r15 paper G7)", () => {
      table.data = grouped(2, 4);
      render(
        <QueryClientProvider client={new QueryClient()}>
          <TablePage path="/d/two.csv" onClose={() => {}} />
        </QueryClientProvider>,
      );
      expect(screen.getByRole("button", { name: "Test a trend…" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Test a trend…" })).toHaveAccessibleDescription("A trend needs 3 or more groups.");
      expect(screen.getByText("A trend needs 3 or more groups.")).toBeVisible();
    });

    it("shows no notice on its page, and says why Agreement is off", () => {
      table.data = grouped(2, 4);
      render(
        <QueryClientProvider client={new QueryClient()}>
          <TablePage path="/d/two.csv" onClose={() => {}} />
        </QueryClientProvider>,
      );
      expect(screen.queryByText(/Nothing to analyse yet|No groups to compare|No column names/)).toBeNull();
      expect(screen.getByRole("button", { name: "Compare conditions…" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Agree with another measure…" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Agree with another measure…" })).toHaveAccessibleDescription("Agreement needs two measures of the same rows.");
      expect(screen.getByRole("button", { name: "Compare conditions…" })).not.toHaveAccessibleDescription();
    });
  });

  // Regression (r14 paper G3): a numeric id column counted as a second method
  it("never counts a column numbering or naming each row as a measure", () => {
    const ided: Table = { columns: ["id", "only value"], rows: [[1, 0.4], [2, 0.7], [3, 0.2], [4, 0.9]], truncated: false };
    expect(on(ided)).toEqual(["join"]);
    expect(on({ ...ided, columns: ["sample_id", "only value"], rows: ided.rows.map(([i, v]) => [Number(i) * 10, v ?? null]) })).toEqual(["join"]);
  });

  it("leaves Agreement on in the table's page and dialog, with the rest off and why", async () => {
    table.data = methods;
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <TablePage path="/d/methods.csv" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("No groups to compare.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agree with another measure…" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Add another table's columns…" })).toBeEnabled();
    for (const name of ["Compare conditions…", "Test a trend…", "Make a figure…"]) expect(screen.getByRole("button", { name })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Agree with another measure…" }));
    expect(screen.getByTestId("command")).toHaveTextContent("agreement null");
  });
});
import { TOOLS } from "@/lib/tools";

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
/** The same with a third group, enough for a trend. */
const de3: Table = { ...de, rows: [...de.rows, ["S1", "Spät", 140.2, 61], ["S2", "Spät", 151.7, 63]], total: 6 };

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

  it("opens as it was read, its rows shown, then Compare, Trend or Figure on it", async () => {
    table.data = de3;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TablePage path="/d/measurements_de.csv" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("6 rows and 4 columns")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Fläche [µm²]" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(7);
    await userEvent.click(screen.getByRole("button", { name: `${TOOLS.trend.name}…` }));
    expect(screen.getByTestId("command").textContent).toBe('stats {"analyses":["trend"]}');
  });

  it("says so when it cannot be read, offering nothing to run on it", () => {
    table.data = undefined;
    table.isError = true;
    table.error = new Error("cannot read x.csv: [Errno 13] Permission denied");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TablePage path="/d/x.csv" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("x.csv could not be read.")).toBeTruthy();
    expect(screen.getByRole("button", { name: `${TOOLS.compare.name}…` })).toBeDisabled();
  });

  it("says a file of binary data could not be read as a table, and offers nothing, no hint either (r15 paper G5)", () => {
    table.data = undefined;
    table.isError = true;
    table.error = new Error("cannot read corrupt.csv: corrupt.csv could not be read as a table: it is not text");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TablePage path="/d/corrupt.csv" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("corrupt.csv could not be read as a table: it is not text")).toBeTruthy();
    expect(screen.queryByText(/cannot read/)).toBeNull();
    expect(screen.queryByText(/check it reads right/)).toBeNull();
    for (const c of TABLE_COMMANDS) expect(screen.getByRole("button", { name: c.text })).toBeDisabled();
    table.isError = false;
    table.error = null;
  });
});

describe("a run's table opened on its own (r15 walk C-1)", () => {
  it("shows a share in % under its % heading, as the run's tables do, never 100× too small", () => {
    table.data = { columns: ["condition", "volume_fraction", "n_domains"], rows: [["A", 0.00112, 3], ["B", 0.0025, 4]], truncated: false, total: 2 };
    table.isError = false;
    table.error = null;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TablePage path="/d/domains_per_stack.csv" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("columnheader", { name: /^Volume fraction \(%\)/ })).toBeTruthy();
    const cells = screen.getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toContain("0.112");
    expect(cells).not.toContain("0.00112");
    // text as written, counts as counted
    expect(cells).toEqual(expect.arrayContaining(["A", "3"]));
  });
});

describe("a table whose rows are all in one group (r15 paper G6)", () => {
  it("says every row is in that one group, never that no column names the groups", () => {
    const one: Table = { columns: ["grp", "value"], rows: [["only", 1.4], ["only", 2.7], ["only", 0.9]], truncated: false };
    expect(tableProblem(one)?.why).toBe("Every row is in one group (only): there is nothing to compare.");
    const two: Table = { columns: ["grp", "a", "b"], rows: [["only", 1.4, 1.5], ["only", 2.7, 2.6], ["only", 0.9, 1.1]], truncated: false };
    expect(tableProblem(two)?.why).toBe("Every row is in one group (only): there is nothing to compare. Two measures of the same rows (two methods, one row per image) can still be checked with Agree with another measure.");
  });
});

describe("a table opened on its own page", () => {
  it("never asks to check a table nothing can be run on and choose what to do (r13 ood L15)", () => {
    table.data = { columns: [], rows: [], truncated: false };
    table.isError = false;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TablePage path="/d/empty.csv" onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/This table is empty/)).toBeTruthy();
    expect(screen.queryByText(/check it reads right/)).toBeNull();
  });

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
