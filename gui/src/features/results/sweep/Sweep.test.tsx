import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Analysis, Param, Sweep } from "@/api/types";
import { CATALOG as catalog } from "@/test/catalog";
import { SweepDialog } from "./SweepDialog";
import { SweepView } from "./SweepView";

const { api } = vi.hoisted(() => ({ api: { sweep: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

// the served catalog's parameters in brief (the test catalog keeps their names only)
const number = (name: string, label: string, advanced: boolean) => ({ name, label, kind: "number", group: "params", default: 1.5, advanced, unit: null }) as unknown as Param;
const domains = { ...(catalog.find((a) => a.id === "domains") as Analysis), params: [number("n_sigma", "Above the noise by", true), number("enrich", "Brighter than surroundings by", false)] };
const order = ["Gel", "Low 0.5%", "Mid 1%", "High 1.5%"];
const values = [1.3, 1.5, 2];

const SWEEP: Sweep = {
  tool: "domains",
  setting: "enrich",
  label: "Brighter than surroundings by",
  unit: null,
  parent: "/runs/a",
  conditions: order,
  measures: ["volume_fraction"],
  runs: values.map((value) => ({ value, path: value === 1.5 ? "/runs/a" : `/runs/a enrich ${value}`, job: value === 1.5 ? null : `j${value}`, status: "succeeded", parent: value === 1.5 })),
  means: values.flatMap((value) => order.map((condition, i) => ({ value, measure: "volume_fraction", condition, mean: (i + 1) / (10 * value), sem: 0.01, n: 3 }))),
  // the run's own test of the highest mean against the lowest is clear at every value
  contrasts: values.map((value) => ({ value, measure: "volume_fraction", group_a: "High 1.5%", group_b: "Gel", cliffs_delta: 1, p: 0.002, q: 0.004 })),
  trends: values.map((value) => ({ value, measure: "volume_fraction", rho: 0.86, p: 0.0003, q: 0.0006, n: 12 })),
};

const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

beforeAll(() => {
  // jsdom has no <dialog> methods
  HTMLDialogElement.prototype.showModal ??= vi.fn(function (this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close ??= vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
  });
});
afterEach(() => vi.clearAllMocks());

describe("Repeat at other values", () => {
  it("starts one run per value the run does not have, and shows a refusal", async () => {
    const onStart = vi.fn().mockRejectedValueOnce(new Error("1000 is above what it accepts")).mockResolvedValue(undefined);
    const onClose = vi.fn();
    wrap(<SweepDialog analysis={domains} resolved={{ params: { enrich: 1.5 } }} of="this run" onClose={onClose} onStart={onStart} />);
    expect(screen.getByRole("combobox", { name: "Setting" })).toHaveValue("enrich");
    const box = screen.getByRole("textbox", { name: "Values" });
    fireEvent.change(box, { target: { value: "1.3, x" } });
    expect(screen.getByText("“x” is not a number.")).toBeInTheDocument();
    fireEvent.change(box, { target: { value: "1.3, 1.5, 2.0" } });
    expect(screen.getByText(/This run uses 1\.5; this starts 2 linked runs, at 1\.3 and 2\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start 2 runs" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("1000 is above what it accepts");
    expect(onStart).toHaveBeenCalledWith("enrich", [1.3, 2]);
    fireEvent.click(screen.getByRole("button", { name: "Start 2 runs" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("says when an analysis has nothing to vary", () => {
    wrap(<SweepDialog analysis={undefined} resolved={null} of="this run" onClose={vi.fn()} onStart={vi.fn()} />);
    expect(screen.getByText("This analysis has no number setting to repeat it at.")).toBeInTheDocument();
  });
});

describe("the Sweep view", () => {
  it("names every run, says whether the conclusion holds, and lists the numbers the chart draws", async () => {
    api.sweep.mockResolvedValue(SWEEP);
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    expect(await screen.findByRole("heading", { name: "3 values of “Brighter than surroundings by”" })).toBeInTheDocument();
    expect(api.sweep).toHaveBeenCalledWith("/runs/a", order);
    const runs = screen.getByRole("list", { name: "The runs of this sweep" });
    expect(within(runs).getByRole("link", { name: "1.3" })).toHaveAttribute("href", "/results?job=j1.3");
    expect(within(runs).getByText("1.5 (the original run)")).toBeInTheDocument();
    expect(screen.getByText(/The conclusion \(High 1\.5% highest; trend ρ > 0\) holds at all 3 values/)).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getAllByText("+0.86, q < 0.001")).toHaveLength(3);
    expect(screen.getByText(/Settings tried after seeing the data are not independent tests/)).toBeInTheDocument();
  });

  it("says why it cannot be read", async () => {
    api.sweep.mockRejectedValue(new Error("this run has not been repeated at other values"));
    // the run lists its base gel last: a series is read along its order, the base first
    wrap(<SweepView path="/runs/a" order={[...order.slice(1), order[0]!]} control={null} jobs={[]} />);
    expect(await screen.findByText("this run has not been repeated at other values")).toBeInTheDocument();
    expect(api.sweep).toHaveBeenCalledWith("/runs/a", order);
  });
});
