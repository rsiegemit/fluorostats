import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { RunFile, Table } from "@/api/types";
import { TEST_CATALOG } from "@/test/catalog";
import { commandTarget, isGroupable, isResultsTable, resultFigure } from "./tableModel";
import { TablesTab } from "./TablesTab";
import { TOOLS } from "@/lib/tools";

const contrasts: Table = { columns: ["metric", "group_a", "group_b", "cliffs_delta", "q"], rows: [["volume_fraction", "Control", "Treated", 1, 0.09]], truncated: false };
const perStack: Table = { columns: ["group", "stack", "volume_fraction"], rows: [["Control", "c1", 0.1], ["Control", "c2", 0.2], ["Treated", "t1", 0.3]], truncated: false };
const perObject: Table = { columns: ["group", "stack", "label", "eq_diameter_um"], rows: [["Control", "c1", 1, 30], ["Control", "c1", 2, 31], ["Treated", "t1", 1, 40]], truncated: false };
const summary: Table = { columns: ["group", "metric", "mean", "sem"], rows: [["Control", "volume_fraction", 0.15, 0.05], ["Treated", "volume_fraction", 0.3, 0]], truncated: false };
const noTests: Table = { columns: ["metric", "group_a", "group_b", "n_a", "n_b", "U", "p", "q", "cliffs_delta", "test", "correction", "reason"], rows: [], truncated: false };
const TABLES: Record<string, Table> = { "/run/none/contrasts.csv": noTests, "/run/contrasts.csv": contrasts, "/run/domains_per_stack.csv": perStack, "/run/domains_per_domain.csv": perObject, "/run/pairwise.csv": contrasts, "/run/domains_group_summary.csv": summary };

// The commands run on whatever path they are given; show it instead of opening a dialog.
vi.mock("@/features/commands/CommandDialog", () => ({
  CommandDialog: ({ command, input, variant, given, onClose }: { command: string; input: string; variant?: string; given?: Record<string, unknown>; onClose: () => void }) => (
    <button type="button" data-testid="dialog" onClick={onClose}>{`${command} ${variant} ${input} ${JSON.stringify(given)}`}</button>
  ),
}));

vi.mock("@/api/hooks", () => ({
  useTable: (path: string) => ({ data: TABLES[path], isPending: false, isError: false, error: null }),
  useAnalyses: () => ({ data: TEST_CATALOG, isPending: false }),
  useCommandCatalog: () => ({ data: [], isPending: false }),
  useRoots: () => ({ data: { roots: ["/run"] } }),
}));

const file = (name: string): RunFile => ({ name, path: `/run/${name}`, kind: "table", size: 100 });
const open = (name: RegExp) => userEvent.click(screen.getByRole("radio", { name }));
const analyse = () => userEvent.click(screen.getByRole("button", { name: "Analyse" }));

/** The table Compare groups runs on, read off the dialog it opens (then closed); null when the menu does not offer it. */
async function compareTarget(): Promise<string | null> {
  await analyse();
  const item = screen.queryByRole("menuitem", { name: `${TOOLS.compare.name}…` });
  if (!item) {
    await userEvent.keyboard("{Escape}");
    return null;
  }
  await userEvent.click(item);
  const dialog = screen.getByTestId("dialog");
  const target = dialog.textContent?.split(" ")[2] ?? null;
  await userEvent.click(dialog);
  return target;
}

describe("a table's column widths", () => {
  it("change from each heading's edge, by keyboard as by dragging, on the heading and every cell, and go back on Home", async () => {
    render(<TablesTab files={[file("domains_per_stack.csv")]} tool="domains" />);
    const heads = within(screen.getByRole("table")).getAllByRole("button");
    expect(heads).toHaveLength(3);
    // one tab stop per column: its heading; the edge is for the pointer only
    expect(document.querySelectorAll("th [tabindex='0']")).toHaveLength(0);
    const head = heads[1]!;
    expect(head).toHaveAccessibleDescription(/(Option|Alt) with the left and right arrows/);
    head.focus();
    // jsdom lays nothing out (width 0): the first press sets the narrowest width, each next one steps 8 px
    await userEvent.keyboard("{Alt>}{ArrowRight}{ArrowRight}{/Alt}");
    const column = [head.closest("th")!, ...screen.getAllByRole("cell").filter((c) => (c as HTMLTableCellElement).cellIndex === 1)];
    for (const cell of column) expect(cell.style.width).toBe("56px");
    // the new width is said aloud, as a slider says its value (r10 a11y N7)
    expect(head.closest("th")!.querySelector("[aria-live='polite']")).toHaveTextContent("Width 56 px");
    await userEvent.keyboard("{Alt>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Alt}");
    expect(head.closest("th")!.style.width).toBe("48px"); // never narrower than its heading's first letters
    // arrows alone leave the width (and the page's scrolling) alone
    await userEvent.keyboard("{ArrowRight}");
    expect(head.closest("th")!.style.width).toBe("48px");
    await userEvent.keyboard("{Alt>}{Home}{/Alt}");
    expect(head.closest("th")!.style.width).toBe("");
    expect(head.closest("th")!.querySelector("[aria-live='polite']")).toHaveTextContent("Own width");
  });

  it("never sorts on the click that ends a drag of an edge, wherever it lands (Firefox: the next heading)", () => {
    render(<TablesTab files={[file("domains_per_stack.csv")]} tool="domains" />);
    const ths = screen.getAllByRole("columnheader");
    const edge = ths[0]!.querySelector<HTMLElement>("[title^='Drag to resize']")!;
    edge.setPointerCapture = vi.fn();
    fireEvent.pointerDown(edge, { pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(edge, { pointerId: 1, clientX: 180 });
    fireEvent.pointerUp(edge, { pointerId: 1, clientX: 180 });
    fireEvent.click(within(ths[1]!).getByRole("button"));
    expect(ths[1]).toHaveAttribute("aria-sort", "none");
    // a click after the drag has ended sorts as ever
    return new Promise<void>((done) =>
      setTimeout(() => {
        fireEvent.click(within(ths[1]!).getByRole("button"));
        expect(ths[1]).toHaveAttribute("aria-sort", "ascending");
        done();
      }),
    );
  });
});

describe("TablesTab", () => {
  it("puts every action in one Analyse menu: the table's commands, then its chart", async () => {
    render(<TablesTab files={[file("domains_per_stack.csv")]} tool="domains" />);
    await analyse();
    // its two conditions are too few for a trend: the item says so (r14 walk-3 R13-14)
    const items = [...screen.getByRole("menu", { name: "Analyse" }).querySelectorAll("[role^='menuitem']")].map((i) => i.textContent);
    expect(items).toEqual([`${TOOLS.compare.name}…`, `${TOOLS.trend.name} (needs 3 or more conditions)`, `${TOOLS.figure.name}…`, `${TOOLS.plan.name}…`, `${TOOLS.agreement.name}…`, "Add another table's columns…", "Chart this table"]);
    await userEvent.click(screen.getByRole("menuitemcheckbox", { name: "Chart this table" }));
    expect(screen.getByRole("region", { name: "Chart of Per stack" })).toBeInTheDocument();
    await analyse();
    expect(screen.getByRole("menuitemcheckbox", { name: "Chart this table" })).toHaveAttribute("aria-checked", "true");
  });

  it("says which way Cliff's δ reads once, as its header's tooltip, never as a sentence over the table (aes T4 #3)", async () => {
    render(<TablesTab files={[file("contrasts.csv")]} tool="domains" run={{ path: "/run", order: ["Treated", "Control"], control: "Control" }} />);
    expect(screen.getByRole("button", { name: /^Cliff's δ/ })).toHaveAttribute("title", "cliffs_delta · δ > 0: first condition higher");
    expect(screen.queryByText(/reads as on Summary/)).not.toBeInTheDocument();
  });

  it("says a table of tests with no rows is a run that saved no tests, every column shown (r14 walk-1 N-5)", () => {
    render(<TablesTab files={[{ ...file("contrasts.csv"), path: "/run/none/contrasts.csv" }]} tool="domains" />);
    expect(screen.getByText("This run saved no tests between conditions: the table has its columns and no rows.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Columns" })).toBeInTheDocument();
    expect(screen.queryByText(/header but no rows/)).toBeNull();
  });

  it("names a table without its format", () => {
    render(<TablesTab files={[file("domains_per_stack.csv"), file("contrasts.csv")]} tool="domains" />);
    expect(screen.getByRole("radiogroup", { name: "Tables" })).toHaveTextContent(/^Per stack.*Comparisons/);
    expect(screen.getByRole("radiogroup", { name: "Tables" })).not.toHaveTextContent("CSV");
  });

  it("chooses the table in the toolbar: segments while they fit, a pop-up past four, the name alone for one", async () => {
    const { unmount } = render(<TablesTab files={[file("domains_per_stack.csv")]} tool="domains" />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByText("Per stack")).toHaveAttribute("title", "domains_per_stack.csv");
    unmount();
    render(<TablesTab files={["domains_per_stack.csv", "domains_per_domain.csv", "domains_group_summary.csv", "contrasts.csv", "pairwise.csv"].map(file)} tool="domains" />);
    const pick = screen.getByRole("combobox", { name: "Tables" });
    expect([...pick.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["Per stack", "Per structure", "Per condition", "Comparisons", "pairwise.csv"]);
    await userEvent.selectOptions(pick, "/run/contrasts.csv");
    expect(screen.getByRole("region", { name: "Comparisons table" })).toBeInTheDocument();
  });

  it("says a test and correction every row shares once above the table, in words, and leaves their columns out", () => {
    const tests: Table = {
      columns: ["metric", "group_a", "q", "test", "correction"],
      rows: [
        ["volume_fraction", "A", 0.1, "Mann-Whitney U, two-sided", "Benjamini-Hochberg FDR across 18 metric x group-pair tests"],
        ["volume_fraction", "B", 0.2, "Mann-Whitney U, two-sided", "Benjamini-Hochberg FDR across 18 metric x group-pair tests"],
      ],
      truncated: false,
    };
    TABLES["/run/tests.csv"] = tests;
    render(<TablesTab files={[file("tests.csv")]} tool="domains" />);
    expect(screen.getByText("Mann–Whitney U, two-sided · Benjamini–Hochberg FDR across 18 tests (measure × condition pair)")).toBeInTheDocument();
    expect(screen.getByText("2 rows · 5 columns")).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /Test/ })).toBeNull();
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
  });

  // each family's correction down its rows, in a column cut at the pane's edge
  it("says each family's correction once above the table, and keeps the short family column", () => {
    const tests: Table = {
      columns: ["metric", "group_a", "q", "family", "correction"],
      rows: [
        ["volume_fraction", "A", 0.1, "main", "Benjamini-Hochberg FDR across 7 measures"],
        ["volume_fraction", "B", 0.2, "main", "Benjamini-Hochberg FDR across 7 measures"],
        ["euler_number", "A", 0.3, "secondary", "Benjamini-Hochberg FDR across 2 measures"],
      ],
      truncated: false,
    };
    TABLES["/run/families.csv"] = tests;
    render(<TablesTab files={[file("families.csv")]} tool="domains" />);
    expect(screen.queryByRole("columnheader", { name: /Correction/ })).toBeNull();
    expect(screen.getByRole("columnheader", { name: /Family/ })).toBeInTheDocument();
    expect(screen.getByText(/Benjamini–Hochberg FDR across 7 measures; .*Benjamini–Hochberg FDR across 2 measures/)).toBeInTheDocument();
  });

  // r15 walk-6 N7: the cell is the smaller U, the file's U is of the first condition: the heading says which
  it("heads a comparisons table's U as the smaller of the two, as its cells give it", () => {
    TABLES["/run/u.csv"] = { columns: ["metric", "group_a", "group_b", "n_a", "n_b", "U", "q"], rows: [["volume_fraction", "A", "B", 6, 8, 36, 0.01]], truncated: false };
    render(<TablesTab files={[file("u.csv")]} tool="domains" />);
    expect(screen.getByRole("columnheader", { name: /^U \(smaller of the two\)/ })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "12" })).toBeInTheDocument();
  });

  it("keeps a test column that differs between rows, its name with the en dash", () => {
    TABLES["/run/mixed.csv"] = { columns: ["metric", "test"], rows: [["a", "Mann-Whitney U, two-sided"], ["b", "Kruskal-Wallis H"]], truncated: false };
    render(<TablesTab files={[file("mixed.csv")]} tool={null} />);
    expect(screen.getByRole("cell", { name: "Mann–Whitney U, two-sided" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Kruskal–Wallis H" })).toBeInTheDocument();
    expect(screen.getByText("2 rows · 2 columns")).toBeInTheDocument();
  });

  it("runs Compare groups, Plan sample size and Make a figure on the per-sample table while a table of test results is open", async () => {
    render(<TablesTab files={[file("contrasts.csv"), file("domains_per_stack.csv")]} tool="domains" />);
    expect(await compareTarget()).toBe("/run/domains_per_stack.csv");
  });

  it("runs them on the open table when it has a row per sample or object and groups to compare", async () => {
    render(<TablesTab files={[file("domains_per_stack.csv"), file("domains_per_domain.csv"), file("domains_group_summary.csv")]} tool="domains" />);
    expect(await compareTarget()).toBe("/run/domains_per_stack.csv");
    await open(/^Per structure/);
    expect(await compareTarget()).toBe("/run/domains_per_domain.csv");
    await open(/^Per condition/);
    expect(await compareTarget()).toBe("/run/domains_per_stack.csv");
  });

  it("works on a run with no per-sample table, and offers nothing when no table can be compared", async () => {
    render(<TablesTab files={[file("domains_per_domain.csv"), file("pairwise.csv")]} tool={null} />);
    expect(await compareTarget()).toBe("/run/domains_per_domain.csv");
    await open(/^pairwise\.csv/);
    expect(await compareTarget()).toBeNull();
  });
});

describe("a journal figure of a table of test results", () => {
  it("is offered on the open results table itself, set up for it, and not on per-sample data", async () => {
    render(<TablesTab files={[file("contrasts.csv"), file("domains_per_stack.csv")]} tool="domains" />);
    await analyse();
    // one "Make a figure…", which on a table of test results draws that table
    expect(screen.getAllByRole("menuitem", { name: /figure/i })).toHaveLength(1);
    await userEvent.click(screen.getByRole("menuitem", { name: "Make a figure…" }));
    expect(screen.getByTestId("dialog")).toHaveTextContent('figure heatmap /run/contrasts.csv {"rows":"metric","value":"cliffs_delta","columns":"group_b"}');
    await userEvent.click(screen.getByTestId("dialog"));
    await open(/^Per stack/);
    await analyse();
    await userEvent.click(screen.getByRole("menuitem", { name: "Make a figure…" }));
    expect(screen.getByTestId("dialog")).toHaveTextContent("figure undefined /run/domains_per_stack.csv undefined");
  });

  it("draws intervals as a forest, other estimates as a lollipop, and nothing without a number to draw", () => {
    const fold: Table = { columns: ["metric", "group_a", "group_b", "fold_change_median", "ci_low", "ci_high"], rows: [], truncated: false };
    expect(resultFigure(fold)).toEqual({ variant: "forest", values: { label: "metric", value: "fold_change_median", low: "ci_low", high: "ci_high" } });
    const z: Table = { columns: ["metric", "group_a", "group_b", "z", "p", "q"], rows: [], truncated: false };
    expect(resultFigure(z)).toEqual({ variant: "lollipop", values: { label: "metric", value: "z" } });
    expect(resultFigure({ columns: ["metric", "note"], rows: [], truncated: false })).toBeNull();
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

describe("a long table of condition summaries (walk-4 N1, lead decision 6)", () => {
  it("gives each row its own measure's scale, decimals and unit, and names the table", () => {
    TABLES["/run/long_group_summary.csv"] = {
      columns: ["group", "n", "metric", "mean", "sem"],
      rows: [
        ["Day 1", 7, "volume_fraction", 0.5031, 0.0396],
        ["Day 1", 7, "n_components", 8385.4, 120.5],
        ["Day 5", 7, "n_components", 12426, 130.5],
      ],
      truncated: false,
    };
    render(<TablesTab files={[file("long_group_summary.csv")]} tool="quant3d" />);
    const cells = within(screen.getByRole("table")).getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toContain("50.3 %");
    expect(cells).toContain("4.0 %");
    expect(cells).toContain("8,385");
    expect(cells).toContain("12,426");
  });

  it("writes each mean as the board does and its SEM at the mean's decimals, never finer (r14 walk-3 R14-6)", () => {
    TABLES["/run/coverage_group_summary.csv"] = {
      columns: ["group", "n", "metric", "mean", "sem"],
      rows: [
        ["Day 1", 7, "volume_fraction", 0.06381, 0.01208],
        ["Day 5", 6, "volume_fraction", 0.34765, 0.0105],
        ["Day 1", 7, "n_components", 216.1, 23.23],
      ],
      truncated: false,
    };
    render(<TablesTab files={[file("coverage_group_summary.csv")]} tool="quant3d" />);
    const cells = within(screen.getByRole("table")).getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toEqual(expect.arrayContaining(["6.38\u00a0%", "1.21\u00a0%", "34.8\u00a0%", "1.1\u00a0%", "216", "23"]));
    expect(cells).not.toContain("1.05\u00a0%");
  });
});
