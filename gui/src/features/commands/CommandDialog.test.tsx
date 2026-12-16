// A command dialog names the table it reads as the Tables tab does: a file two analyses write (per_file.csv) in the
// words of the analysis that wrote it, so a 2D run's table is "per image", never "per stack" (r14 hc R1).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Analysis, Command, Listing, Run, Table } from "@/api/types";
import { CommandDialog } from "./CommandDialog";
import type { ParentRun } from "./commandModel";

const { api } = vi.hoisted(() => ({ api: { commands: vi.fn(), table: vi.fn(), jobs: vi.fn(), analyses: vi.fn(), palette: vi.fn(), roots: vi.fn(), run: vi.fn(), files: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const STATS: Command = { id: "stats", title: "Compare groups", summary: "Compares the groups.", input: "table", params: [], variants: [], column_defaults: {}, outputs: [] };
const analysis = (id: "quant3d" | "quant2d", words: string) => ({ id, outputs: { per_sample: "per_file.csv" }, output_labels: { per_sample: words } }) as unknown as Analysis;
// the 3D analysis first, as the catalog lists it: a guess by file name alone takes its words
const ANALYSES = [analysis("quant3d", "Per stack"), analysis("quant2d", "Per image")];
const TABLE: Table = { columns: ["condition", "area"], rows: [["A", 1], ["B", 2]], truncated: false, total: 2 };
const RUN = "/work/runs/flat run";
const INPUT = `${RUN}/per_file.csv`;

function open(parent?: ParentRun) {
  api.commands.mockResolvedValue([STATS]);
  api.table.mockResolvedValue(TABLE);
  api.jobs.mockResolvedValue([]);
  api.analyses.mockResolvedValue(ANALYSES);
  api.palette.mockResolvedValue([]);
  api.roots.mockResolvedValue({ roots: ["/work"], workdir: "/work" });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CommandDialog command="stats" input={INPUT} run={parent} onClose={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the table a command dialog reads, in words", () => {
  afterEach(() => vi.clearAllMocks());

  it("takes the analysis of the 2D run it was opened from", async () => {
    open({ path: RUN, control: null, tool: "quant2d" });
    expect(await screen.findByText(/On the per image table\./)).toBeInTheDocument();
    expect(screen.queryByText(/per stack/i)).not.toBeInTheDocument();
    expect(api.run).not.toHaveBeenCalled();
  });

  it("reads the record beside a table opened on its own", async () => {
    api.files.mockResolvedValue({ path: RUN, parent: "/work/runs", entries: [], kind: "run" } as Listing);
    api.run.mockResolvedValue({ path: RUN, tool: "quant2d", config: { tool: "quant2d" }, files: [], truncated: false, warning: null } as unknown as Run);
    open();
    expect(await screen.findByText(/On the per image table\./)).toBeInTheDocument();
    expect(api.run).toHaveBeenCalledWith(RUN);
  });

  // Regression: a table in a plain folder asked for a run record that is not there (a 404 in the console)
  it("never asks for a record a plain folder of tables does not hold", async () => {
    api.files.mockResolvedValue({ path: RUN, parent: "/work/runs", entries: [], kind: "folder" } as Listing);
    open();
    expect(await screen.findByText(/On the per stack table\./)).toBeInTheDocument();
    expect(api.files).toHaveBeenCalledWith(RUN);
    expect(api.run).not.toHaveBeenCalled();
  });

  it("keeps a 3D run's words", async () => {
    open({ path: RUN, control: null, tool: "quant3d" });
    expect(await screen.findByText(/On the per stack table\./)).toBeInTheDocument();
  });
});
