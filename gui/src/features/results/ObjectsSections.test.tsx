import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import type { Run, Table } from "@/api/types";
import type { SummarySpec } from "./summaryModel";
import { ObjectsSection } from "./ObjectsSections";

// A real tube run lists tens of thousands of objects, the conditions one after another:
// the server's default 5,000-row cap would leave the second condition out entirely.
const ROWS = [...Array.from({ length: 4_000 }, (_, i) => ["a1", "First", 1, i + 1, 10 + (i % 7)]), ...Array.from({ length: 3_000 }, (_, i) => ["b1", "Second", 1, i + 1, 14 + (i % 5)])];
const OBJECTS: Table = { columns: ["file", "condition", "replicate", "object", "eq_diameter_um"], rows: ROWS, truncated: false, total: ROWS.length };

const { api } = vi.hoisted(() => ({ api: { table: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

beforeEach(() => {
  // as the server reads a table: the first `maxRows` rows (5,000 unless asked), 0 for every row
  api.table.mockImplementation(async (_path: string, maxRows = 5000) => {
    const rows = maxRows === 0 ? OBJECTS.rows : OBJECTS.rows.slice(0, maxRows);
    return { ...OBJECTS, rows, truncated: rows.length < ROWS.length };
  });
});

const run: Run = { path: "/runs/r", tool: "quant3d", config: {}, files: [{ name: "objects.csv", path: "/runs/r/objects.csv", kind: "table", size: 1 }] };
const spec = { objects: "objects.csv", groupColumn: "condition", labelColumn: "file" } as unknown as SummarySpec;

describe("ObjectsSection", () => {
  it("draws every object of every condition, not the first rows of the table", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ObjectsSection run={run} tool="quant3d" spec={spec} order={["First", "Second"]} control={null} />
      </QueryClientProvider>,
    );
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("row", { name: /First/ })).toHaveTextContent(/^First4,000/);
    expect(within(table).getByRole("row", { name: /Second/ })).toHaveTextContent(/^Second3,000/);
    expect(api.table).toHaveBeenCalledWith("/runs/r/objects.csv", 0);
  });
});
