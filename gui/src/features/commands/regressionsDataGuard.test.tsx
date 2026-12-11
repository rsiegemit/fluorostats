// Release regression (round-10 side-run walk H2): a side run on a results folder the user opened from their own data
// started with its output prefilled beside that folder, so Run wrote into the data without asking.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Command, CommandId, Job, Table } from "@/api/types";
import { CommandDialog } from "./CommandDialog";

const { api } = vi.hoisted(() => ({ api: { commands: vi.fn(), table: vi.fn(), jobs: vi.fn(), analyses: vi.fn(), palette: vi.fn(), roots: vi.fn(), submitJob: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const command = (id: CommandId, title: string, variants: Command["variants"] = []): Command => ({ id, title, summary: `${title}.`, input: "table", params: [], variants, column_defaults: {}, outputs: [] });
const box = { id: "box", label: "Box plot", help: "", takes: [], defaults: {}, required: [], offered_with: [] };
const CATALOG = [command("stats", "Compare groups"), command("power", "Plan sample size"), command("figure", "Make a figure", [box]), command("agreement", "Agreement")];
const TABLE: Table = { columns: ["group", "area", "count"], rows: [["A", 1, 3], ["A", 1.2, 4], ["B", 2, 6], ["B", 2.2, 7]], truncated: false, total: 4 };

// an opened results folder: among the user's data, outside FluoroStats's own folder (the work folder is /work)
const RUN = "/lab/Gel analysis/results/depth run";
const TABLE_FILE = `${RUN}/per_stack.csv`;

function open(id: CommandId) {
  api.commands.mockResolvedValue(CATALOG);
  api.table.mockResolvedValue(TABLE);
  api.jobs.mockResolvedValue([]);
  api.analyses.mockResolvedValue([]);
  api.palette.mockResolvedValue([]);
  api.roots.mockResolvedValue({ roots: ["/lab"], workdir: "/work" });
  api.submitJob.mockResolvedValue({ id: "j1" } as Job);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CommandDialog command={id} input={TABLE_FILE} variant={id === "figure" ? "box" : undefined} run={{ path: RUN, control: null }} onClose={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("a side run on an opened results folder", () => {
  afterEach(() => vi.clearAllMocks());

  it.each<CommandId>(["stats", "power", "figure", "agreement"])("%s starts with no output folder and is sent with none, so it is kept with FluoroStats's runs", async (id) => {
    open(id);
    const output = await screen.findByRole("textbox", { name: "Output folder" });
    expect(output).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(api.submitJob).toHaveBeenCalledTimes(1);
    const sent = api.submitJob.mock.calls[0]![0] as { kind: string; input_file: string; output_dir: string | null };
    expect(sent).toMatchObject({ kind: id, input_file: TABLE_FILE, output_dir: null });
  });
});
