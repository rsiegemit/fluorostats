// Release regressions of the Sweep tab and its Repeat dialog (review rounds 9 to 11): each test fails if its bug returns.
//   D8   correctness r9 H1 (client half): the verdict said "the conclusion holds" over pseudo-replicated time points
//   D9   usability desktop r11 R5b (client half): the verdict said "does not differ" for a repeat that failed
//   D10  paper r9 CRITICAL (client half): the Repeat dialog named the setting's default as the run's own value

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Analysis, Param, Run, Sweep } from "@/api/types";
import { CATALOG as catalog } from "@/test/catalog";
import { RepeatButton } from "./RepeatButton";
import { SweepView } from "./SweepView";

const { api } = vi.hoisted(() => ({ api: { sweep: vi.fn(), files: vi.fn(), startSweep: vi.fn(), startRecordSweep: vi.fn(), recordRepeat: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));

// the folder chooser itself is the library's; here it says where it opened and answers with one folder
vi.mock("@/features/library/FolderPicker", () => ({
  FolderPicker: ({ start, mode }: { start: string; mode: { onPick: (path: string) => void } }) => (
    <button type="button" onClick={() => mode.onPick("/data/wrong")}>
      {`pick in ${start}`}
    </button>
  ),
}));

const threshold = { name: "threshold", label: "Signal threshold", kind: "choice", default: "li", choices: ["otsu", "li", "triangle"], choice_labels: { otsu: "Otsu (most images)", li: "Li (fainter structures)" }, advanced: false, unit: null } as unknown as Param;
const nuclei = { ...(catalog.find((a) => a.id === "quant2d") as Analysis), params: [threshold] } as Analysis;
vi.mock("@/api/hooks", async (orig) => ({
  ...(await orig<typeof import("@/api/hooks")>()),
  useAnalyses: () => ({ data: [nuclei], isPending: false }),
  useJobs: () => ({ data: [], isPending: false }),
  useRun: () => ({ data: undefined, isPending: false }),
}));

const order = ["Gel", "Low 0.5%", "Mid 1%", "High 1.5%"];
const values = [1.3, 1.5, 2];

/** Three values of one setting, every pair's test clear at each (q 0.004), as on a run whose conclusion holds. */
const SWEEP: Sweep = {
  tool: "domains",
  setting: "enrich",
  label: "Brighter than surroundings by",
  unit: null,
  parent: "/runs/a",
  conditions: order,
  measures: ["volume_fraction"],
  runs: values.map((value) => ({ value, path: value === 1.5 ? "/runs/a" : `/runs/a enrich ${value}`, job: value === 1.5 ? null : `j${value}`, status: "succeeded", parent: value === 1.5, setting_value: value })),
  means: values.flatMap((value) => order.map((condition, i) => ({ value, measure: "volume_fraction", condition, mean: (i + 1) / (10 * value), sem: 0.01, n: 3 }))),
  contrasts: values.map((value) => ({ value, measure: "volume_fraction", group_a: "High 1.5%", group_b: "Gel", cliffs_delta: 1, p: 0.002, q: 0.004 })),
  trends: [],
};

const wrap = (ui: React.ReactNode, at = "/") =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>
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

describe("D8: the Sweep verdict claims nothing over time points counted as samples", () => {
  const TIME_POINTS = "its time points were counted as samples, but they are repeated measures of one file";

  it("says a conclusion holds when every value's test is clear, as the control for the next test", async () => {
    api.sweep.mockResolvedValue(SWEEP);
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    expect(await screen.findByText(/^The conclusion \(High 1\.5% highest\) holds at all 3 values \(1\.3, 1\.5 and 2\)\./)).toBeInTheDocument();
  });

  it("says no test is possible, and no conclusion holds, though every q it carries is clear", async () => {
    api.sweep.mockResolvedValue({ ...SWEEP, untested: TIME_POINTS, files: { Gel: 1, "Low 0.5%": 2, "Mid 1%": 2, "High 1.5%": 2 } });
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    expect(await screen.findByText(`No test is possible: ${TIME_POINTS} (1, 2, 2 and 2 files).`)).toBeInTheDocument();
    expect(screen.queryByText(/The conclusion/)).toBeNull();
    expect(screen.queryByText(/holds at/)).toBeNull();
  });
});

// review r2 N8: one sentence, said once for each of 13 measures
describe("N8: a verdict every measure shares is said once, above them", () => {
  const second = SWEEP.means.map((m) => ({ ...m, measure: "n_domains" }));
  const twoMeasures: Sweep = { ...SWEEP, measures: ["volume_fraction", "n_domains"], means: [...SWEEP.means, ...second], contrasts: [...SWEEP.contrasts, ...SWEEP.contrasts.map((c) => ({ ...c, measure: "n_domains" }))] };

  it("says the same conclusion once over the measures, and not under each", async () => {
    api.sweep.mockResolvedValue(twoMeasures);
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    expect(await screen.findByText("The same for each of the 2 measures below:")).toBeInTheDocument();
    expect(screen.getAllByText(/^The conclusion \(High 1\.5% highest\) holds at all 3 values/)).toHaveLength(1);
  });

  it("keeps each measure's own sentence when they differ", async () => {
    const unclear = twoMeasures.contrasts.map((c) => (c.measure === "n_domains" ? { ...c, p: 0.2, q: 0.2 } : c));
    api.sweep.mockResolvedValue({ ...twoMeasures, contrasts: unclear });
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    await screen.findAllByText(/^The conclusion|^No pair of conditions/);
    expect(screen.queryByText(/^The same for each/)).toBeNull();
    expect(screen.getAllByText(/^The conclusion|^No pair of conditions/)).toHaveLength(2);
  });
});

describe("D9: the Sweep verdict reads a repeat that failed as untested, never as 'the conditions do not differ'", () => {
  // no pair is clear (q 0.2), the conditions differ overall at the values that finished; the repeat at 2 crashed and wrote no such test
  const unclear = SWEEP.contrasts.map((c) => ({ ...c, p: 0.2, q: 0.2 }));
  const kruskal = [1.3, 1.5].map((value) => ({ value, measure: "volume_fraction", h: 9, p: 0.01, q: 0.01 }));
  const crashed: Sweep = { ...SWEEP, contrasts: unclear, omnibus: kruskal, runs: SWEEP.runs.map((r) => (r.value === 2 ? { ...r, status: "failed" } : r)) };

  it("says the value was not tested because its run did not finish", async () => {
    api.sweep.mockResolvedValue(crashed);
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    // the verdict in its line, what was not tested under it in another
    const line = await screen.findByText("The conclusion (the conditions differ overall) holds at 1.3 and 1.5.");
    expect(within(line.closest("[data-broken]") as HTMLElement).getByText("Not tested at 2: the run at 2 did not finish.")).toBeInTheDocument();
    expect(screen.queryByText(/do not differ clearly overall/)).toBeNull();
  });

  it("still says the conditions do not differ clearly at a value whose run finished and tested them", async () => {
    api.sweep.mockResolvedValue({ ...crashed, runs: SWEEP.runs, omnibus: [...kruskal, { value: 2, measure: "volume_fraction", h: 1, p: 0.4, q: 0.4 }] });
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    // the verdict in its line, the reason for the value it fails at in the list under it
    expect(await screen.findByText(/holds at 1\.3 and 1\.5 but not at 2\.$/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Where it fails, and why" })).toHaveTextContent("the conditions do not differ clearly overall at 2 (Kruskal–Wallis q = 0.4)");
  });
});

describe("D10: the Repeat dialog names the run's own value of the setting, not the setting's default", () => {
  // an Experiment run at a non-default threshold: its record holds the setting at the top and, in `resolved`, only its conditions
  const otsu = { path: "/runs/nuclei", tool: "quant2d", files: [], truncated: false, config: { tool: "quant2d", status: "complete", threshold: "otsu", resolved: { groups: [{ name: "A" }, { name: "B" }] } } } as unknown as Run;

  it("says the run uses Otsu, offers Li (the default) as a value to repeat at, and leaves Otsu out", async () => {
    api.recordRepeat.mockResolvedValue({ folder: null, folder_why: "its conditions were chosen in the experiment", why: null, missing: null });
    wrap(<RepeatButton run={otsu} autoOpen />, "/?sweep=1");
    const dialog = await screen.findByRole("dialog");
    const choices = within(dialog).getByRole("group", { name: "Choices" });
    expect(within(choices).getByLabelText("Li (fainter structures)")).toBeInTheDocument();
    expect(within(choices).queryByLabelText("Otsu (most images)")).toBeNull();
    fireEvent.click(within(choices).getByLabelText("Li (fainter structures)"));
    expect(within(dialog).getByText(/^This run uses Otsu \(most images\); this starts 1 linked run, at Li \(fainter structures\)\./)).toBeInTheDocument();
    expect(within(dialog).queryByText(/This run uses Li/)).toBeNull();
  });
});

describe("r13 walk-6 M3: a folder chosen for the moved one that does not hold it is never a dead end", () => {
  const run = { path: "/runs/nuclei", tool: "quant2d", files: [], truncated: false, config: { tool: "quant2d", status: "complete" } } as unknown as Run;
  it("keeps the way to choose again, the picker opening beside the folder last chosen", async () => {
    api.recordRepeat.mockImplementation(async (_path: string, input?: string) =>
      input
        ? { folder: null, folder_why: null, why: "3 files this run read are not in “wrong” either (first: a1.tif): choose another folder", missing: "/old/Gels" }
        : { folder: null, folder_why: null, why: "the input folder /old/Gels is not there: choose where the stacks are now", missing: "/old/Gels" },
    );
    wrap(<RepeatButton run={run} autoOpen />, "/?sweep=1");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Choose the folder…" }));
    fireEvent.click(screen.getByRole("button", { name: "pick in /old" }));
    expect(await within(dialog).findByText(/choose another folder\.$/)).toBeInTheDocument();
    expect(api.recordRepeat).toHaveBeenLastCalledWith("/runs/nuclei", "/data/wrong");
    fireEvent.click(within(dialog).getByRole("button", { name: "Choose the folder…" }));
    expect(screen.getByRole("button", { name: "pick in /data" })).toBeInTheDocument();
  });
});
