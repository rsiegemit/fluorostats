import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Analysis, Job, Param, Run, Sweep } from "@/api/types";
import { CATALOG as catalog } from "@/test/catalog";
import { finished } from "./RepeatButton";
import { SweepDialog } from "./SweepDialog";
import { SweepView } from "./SweepView";

const { api } = vi.hoisted(() => ({ api: { sweep: vi.fn(), files: vi.fn(), startSweep: vi.fn() } }));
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
  it("sections the Setting menu with the settings form's own groups, the settings no group names last", () => {
    const analysis = { ...domains, params: [...domains.params, number("zz_unnamed", "A setting no group names", true)] };
    wrap(<SweepDialog analysis={analysis} resolved={{ params: { enrich: 1.5 } }} of="this run" runName="Gels" folder={null} truth={null} onClose={vi.fn()} onStart={vi.fn()} />);
    const setting = screen.getByRole("combobox", { name: "Setting" });
    expect(within(setting).getAllByRole("group").map((g) => g.getAttribute("label"))).toEqual(["Main settings", "Threshold", "More settings"]);
    expect(within(setting).getByRole("group", { name: "Main settings" })).toHaveTextContent("Brighter than surroundings by");
    expect(within(setting).getByRole("group", { name: "Threshold" })).toHaveTextContent("Above the noise by");
    expect(within(setting).getByRole("group", { name: "More settings" })).toHaveTextContent("A setting no group names");
  });

  it("names a size limit once, by its row's name and its unit, when the run's limit is in µm³", () => {
    const sized = { ...domains, params: [{ ...number("min_size", "Ignore specks smaller than", false), kind: "integer", unit: "voxels" }, { ...number("min_size_um3", "Ignore specks smaller than (volume)", false), unit: "µm³" }] } as Analysis;
    wrap(<SweepDialog analysis={sized} resolved={{ min_size_um3: 50 }} of="this run" runName="Gels" folder={null} truth={null} onClose={vi.fn()} onStart={vi.fn()} />);
    expect(within(screen.getByRole("combobox", { name: "Setting" })).getAllByRole("option").map((o) => o.textContent)).toEqual(["Ignore specks smaller than (µm³)"]);
  });

  it("starts one run per value the run does not have, and shows a refusal", async () => {
    const onStart = vi.fn().mockRejectedValueOnce(new Error("1000 is above what it accepts")).mockResolvedValue(undefined);
    const onClose = vi.fn();
    wrap(<SweepDialog analysis={domains} resolved={{ params: { enrich: 1.5 } }} of="this run" runName="Gels" folder={null} truth={null} onClose={onClose} onStart={onStart} />);
    expect(screen.getByRole("dialog", { name: "Repeat “Gels” at other values" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Setting" })).toHaveValue("enrich");
    const box = screen.getByRole("textbox", { name: "Values" });
    fireEvent.change(box, { target: { value: "1.3, x" } });
    expect(screen.getByText("“x” is not a number.")).toBeInTheDocument();
    // Regression (a11y N5): the refusal is the field's description, not only announced
    expect(box).toHaveAccessibleDescription("“x” is not a number. Numbers separated by commas or spaces.");
    expect(box).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(box, { target: { value: "1.3, 1.5, 2.0" } });
    expect(box).toHaveAccessibleDescription("Numbers separated by commas or spaces.");
    expect(screen.getByText(/This run uses 1\.5; this starts 2 linked runs, at 1\.3 and 2\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start 2 runs" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("1000 is above what it accepts");
    expect(onStart).toHaveBeenCalledWith("enrich", [1.3, 2], false, {});
    fireEvent.click(screen.getByRole("button", { name: "Start 2 runs" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("says a value the run's stacks cannot hold as it is typed, and never offers to start it (r15 ood N11)", async () => {
    const check = vi.fn(async (_s: string, values: readonly number[]) => (values.includes(50) ? "50 is more than the 40 slices of the shallowest stack" : null));
    wrap(<SweepDialog analysis={domains} resolved={{ params: { enrich: 1.5 } }} of="this run" runName="Gels" folder={null} truth={null} onClose={vi.fn()} onStart={vi.fn()} check={check} />);
    const box = screen.getByRole("textbox", { name: "Values" });
    fireEvent.change(box, { target: { value: "2, 50" } });
    expect(await screen.findByText("50 is more than the 40 slices of the shallowest stack.")).toBeInTheDocument();
    expect(screen.queryByText(/this starts 2 linked runs/)).toBeNull();
    expect(screen.getByRole("button", { name: "Start 2 runs" })).toBeDisabled();
    expect(box).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(box, { target: { value: "2, 5" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Start 2 runs" })).toBeEnabled());
    expect(check).toHaveBeenCalledWith("enrich", [2, 5]);
  });

  it("says why a run is not offered on other folders", () => {
    wrap(<SweepDialog analysis={domains} resolved={{}} of="this run" runName="Gels" folder={null} folderWhy="its conditions were chosen in the experiment" truth={null} onClose={vi.fn()} onStart={vi.fn()} />);
    expect(screen.getByText("Other folders are not offered: its conditions were chosen in the experiment.")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /^Folder/ })).toBeNull();
  });

  it("names the folder chosen for moved stacks once it is used (r15 Live/Dead R13-12)", () => {
    wrap(<SweepDialog analysis={domains} resolved={{}} of="this run" runName="Gels" folder={null} relocated={{ folder: "/data/Copy LD moved", stacks: 6 }} truth={null} onClose={vi.fn()} onStart={vi.fn()} />);
    expect(screen.getByText("Reads the 6 stacks from “Copy LD moved”.")).toBeInTheDocument();
  });

  it("says why a run opened from its record cannot be repeated, and starts nothing", () => {
    wrap(<SweepDialog analysis={domains} resolved={{}} of="this run" runName="Gels" folder={null} refused="what it read cannot be read now: a1.tif does not exist" truth={null} onClose={vi.fn()} onStart={vi.fn()} />);
    expect(screen.getByText("What it read cannot be read now: a1.tif does not exist.")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Setting" })).toBeNull();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
  });

  it("offers to choose where a moved folder is now, and repeats the run from there", async () => {
    // Regression (walk S17): an older results folder whose input folder moved could not be repeated at all
    api.files.mockResolvedValue({ path: "/data", parent: null, entries: [{ name: "Gels now", path: "/data/Gels now", kind: "folder", size: null, modified: 0, format: null, reader_missing: null }] });
    const onRelocate = vi.fn();
    const why = "the input folder /old/Gels is not there: choose where the stacks are now";
    wrap(<SweepDialog analysis={domains} resolved={{}} of="this run" runName="Gels" folder={null} refused={why} missing="/old/Gels" onRelocate={onRelocate} truth={null} onClose={vi.fn()} onStart={vi.fn()} />);
    // by its name and the folder it was in, never its whole path (r13 walk-3 R13-12)
    expect(screen.getByText(/^The input folder “Gels” in old is not there: choose where the stacks are now\.$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Choose the folder…" }));
    expect(await screen.findByText("Where the stacks are now")).toBeInTheDocument();
  });

  it("offers a run no job ran when its record keeps no status (written once it had finished)", () => {
    const run = { path: "/r", tool: "quant3d", config: { tool: "quant3d" }, files: [], truncated: false } as unknown as Run;
    expect(finished(undefined, run)).toBe(true);
    expect(finished(undefined, { ...run, config: { status: "running" } })).toBe(false);
    expect(finished(undefined, { ...run, config: { status: "complete" } })).toBe(true);
  });

  it("says when an analysis has nothing to vary", () => {
    wrap(<SweepDialog analysis={undefined} resolved={null} of="this run" runName="Gels" folder={null} truth={null} onClose={vi.fn()} onStart={vi.fn()} />);
    expect(screen.getByText("This analysis has no setting to repeat it at.")).toBeInTheDocument();
  });

  it("repeats a run at other choices of a setting, the threshold method, each then scored", async () => {
    const onStart = vi.fn().mockResolvedValue(undefined);
    const threshold = { name: "threshold", label: "Signal threshold", kind: "choice", default: "li", choices: ["otsu", "li", "triangle"], choice_labels: { otsu: "Otsu (most images)", li: "Li (fainter structures)" }, advanced: false, unit: null } as unknown as Param;
    const quant = { ...domains, id: "quant2d", params: [threshold] } as Analysis;
    wrap(<SweepDialog analysis={quant} resolved={{}} of="this run" runName="Nuclei" folder={null} truth="/data/truth" onClose={vi.fn()} onStart={onStart} />);
    // the run's own choice is not offered again
    const choices = screen.getByRole("group", { name: "Choices" });
    expect(within(choices).queryByLabelText("Li (fainter structures)")).toBeNull();
    // a list to tick: checkboxes, not switches (the hint below says "tick")
    expect(within(choices).getAllByRole("checkbox")).toHaveLength(2);
    expect(within(choices).queryByRole("switch")).toBeNull();
    // Regression (walk L7): Start disabled with nothing ticked says why beside it
    expect(screen.getByText("This run uses Li (fainter structures). Tick at least one value to start.")).toBeInTheDocument();
    fireEvent.click(within(choices).getByLabelText("Otsu (most images)"));
    fireEvent.click(within(choices).getByLabelText("triangle"));
    expect(screen.getByText("This run uses Li (fainter structures); this starts 2 linked runs, at Otsu (most images) and triangle.")).toBeInTheDocument();
    expect(screen.getByText(/This run was scored against truth; each repeat is scored against it too/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start 2 runs" }));
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("threshold", ["otsu", "triangle"], true, {}));
  });

  it("repeats a folder run on the folders beside the one it read, scored against each folder's own truth", async () => {
    api.files.mockResolvedValue({
      path: "/bench",
      parent: null,
      entries: ["c75", "c00", "c25", "notes.txt"].map((name) => ({ name, path: `/bench/${name}`, kind: name.endsWith(".txt") ? "file" : "folder" })),
    });
    const onStart = vi.fn().mockResolvedValue(undefined);
    wrap(<SweepDialog analysis={undefined} resolved={null} of="this run" runName="Nuclei" folder="/bench/c00" truth="/bench/c00" onClose={vi.fn()} onStart={onStart} />);
    expect(screen.getByRole("combobox", { name: "Setting" })).toHaveValue("input_dir");
    const folders = await screen.findByRole("group", { name: "Folders beside the one this run read" });
    // ticked with checkboxes: a value to run is ticked, a setting is switched
    expect(within(folders).getAllByRole("checkbox").map((c) => c.parentElement?.textContent)).toEqual(["c25", "c75"]);
    expect(api.files).toHaveBeenCalledWith("/bench");
    fireEvent.click(within(folders).getByLabelText("c75"));
    fireEvent.click(within(folders).getByLabelText("c25"));
    expect(screen.getByText("This run uses c00; this starts 2 linked runs, at c25 and c75.")).toBeInTheDocument();
    expect(screen.getByText(/each folder is scored against its own ground truth/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Score each repeat against the ground truth" }));
    fireEvent.click(screen.getByRole("button", { name: "Start 2 runs" }));
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("input_dir", ["/bench/c25", "/bench/c75"], false, {}));
  });

  it("says when no folder lies beside the run's, or they cannot be listed", async () => {
    api.files.mockResolvedValueOnce({ path: "/bench", parent: null, entries: [] });
    const props = { analysis: undefined, resolved: null, of: "this run", runName: "Nuclei", truth: null, onClose: vi.fn(), onStart: vi.fn() };
    const { unmount } = wrap(<SweepDialog {...props} folder="/bench/c00" />);
    expect(await screen.findByText("There is no other folder beside the one this run read.")).toBeInTheDocument();
    unmount();
    api.files.mockRejectedValueOnce(new Error("no access"));
    wrap(<SweepDialog {...props} folder="/other/c00" />);
    expect(await screen.findByText(/could not be listed: no access/)).toBeInTheDocument();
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
    // the run repeated is a row of its own, tagged "original", never a phrase run into its neighbour
    expect(within(runs).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1.3", "1.5 original", "2"]);
    const holds = screen.getByText(/The conclusion \(High 1\.5% highest; trend along the conditions' order ρ > 0\) holds at all 3 values/);
    // the verdict is its own line; the note on the trend is a quieter one under it, both in one block
    const block = holds.closest("[data-broken]")!;
    expect(block).toHaveAttribute("data-broken", "false");
    expect(holds).not.toHaveTextContent("not one of the board's tests");
    expect(block).toHaveTextContent("not one of the board's tests");
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getAllByText("+0.86, q = 0.0006")).toHaveLength(3);
    // the board's precision: three significant figures (1/15 is 6.67 %, not 7 %)
    expect(within(table).getAllByText(/^6\.67\s%$/)).toHaveLength(1);
    expect(within(table).getByText(/this sweep's own test, not one of the board's/)).toBeInTheDocument();
    // a number setting is a line per condition, its name kept in case inside a sentence
    expect(screen.getByRole("img", { name: /against “Brighter than surroundings by” for Gel/ })).toBeInTheDocument();
    expect(screen.getByText(/Settings tried after seeing the data are not independent tests/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Run the missing/ })).toBeNull();
  });

  it("shows the measures tested separately too, so a conclusion they reverse is seen (r14 walk-3 R14-1)", async () => {
    const m = "n_domains";
    const means = values.flatMap((value) => order.map((condition, i) => ({ value, measure: m, condition, mean: value === 1.3 ? i + 1 : 4 - i, sem: 0.1, n: 3 })));
    const contrasts = values.map((value) => (value === 1.3 ? { value, measure: m, group_a: "High 1.5%", group_b: "Gel", cliffs_delta: 1, p: 0.002, q: 0.002 } : { value, measure: m, group_a: "High 1.5%", group_b: "Gel", cliffs_delta: -1, p: 0.002, q: 0.002 }));
    api.sweep.mockResolvedValue({ ...SWEEP, measures: [...SWEEP.measures, m], separate: [m], means: [...SWEEP.means, ...means], contrasts: [...SWEEP.contrasts, ...contrasts] });
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    expect(await screen.findByRole("heading", { name: "Tested separately" })).toBeInTheDocument();
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    // the main measure first, the separate one after the heading that names it apart
    expect(headings.indexOf("Tested separately")).toBeGreaterThan(1);
    expect(headings.indexOf("Tested separately")).toBeLessThan(headings.length - 1);
    const line = screen.getAllByText(/^The conclusion \(Gel highest/).find((p) => p.closest("[data-broken]")?.getAttribute("data-broken") === "true");
    expect(line).toHaveTextContent(/but not at 1\.3/);
    // the reasons are a list under the line, one at each value it fails; the warn colour is a mark, not the text
    const reasons = within(line!.closest("[data-broken]") as HTMLElement).getByRole("list", { name: "Where it fails, and why" });
    expect(within(reasons).getAllByRole("listitem").length).toBeGreaterThan(0);
  });

  it("tests nothing when time points were counted as samples, and names the files", async () => {
    api.sweep.mockResolvedValue({ ...SWEEP, untested: "its time points were counted as samples, but they are repeated measures of one file", files: { Gel: 1, "Low 0.5%": 2, "Mid 1%": 2, "High 1.5%": 2 } });
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    expect(await screen.findByText("No test is possible: its time points were counted as samples, but they are repeated measures of one file (1, 2, 2 and 2 files).")).toBeInTheDocument();
    expect(screen.queryByText(/The conclusion/)).toBeNull();
    const legend = screen.getByRole("list", { name: "Legend" });
    expect(within(legend).getByText("Gel (1 file)")).toBeInTheDocument();
    expect(within(legend).queryByText(/samples/)).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Trend ρ" })).toBeNull();
  });

  it("says a condition's n once, in its head, when it is the same at every value", async () => {
    // Regression: "(n = 6)" on every row of one condition read as if n changed with the setting
    const means = SWEEP.means.map((m) => (m.condition === "Gel" ? { ...m, n: 2 } : m));
    api.sweep.mockResolvedValue({ ...SWEEP, means });
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[]} />);
    expect(await screen.findByRole("columnheader", { name: "Gel, n = 2" })).toBeInTheDocument();
    expect(screen.queryByText(/\(n = 2\)/)).toBeNull();
    // every other condition's head says its n too, never some and not others (r13 paper N19)
    const heads = screen.getAllByRole("columnheader").slice(1).filter((h) => h.textContent !== "Trend ρ");
    for (const h of heads) expect(h.textContent).toMatch(/, n = \d+$/);
  });

  it("says n per value where it varies, and runs a value that did not finish again", async () => {
    const runs = SWEEP.runs.map((r) => (r.value === 2 ? { ...r, status: "cancelled", setting_value: 2 } : r));
    const means = SWEEP.means.filter((m) => m.value !== 2).map((m) => (m.value === 1.3 && m.condition === "Gel" ? { ...m, n: 1 } : m));
    api.sweep.mockResolvedValue({ ...SWEEP, runs, means });
    api.startSweep.mockResolvedValue([]);
    const parent = { id: "p", output_dir: "/runs/a" } as Job;
    wrap(<SweepView path="/runs/a" order={order} control={null} jobs={[parent]} />);
    expect(await screen.findByText("2 of 3 runs have finished; the run at 2 did not finish, so that value is missing.")).toBeInTheDocument();
    expect(screen.getByText(/^7\.69\s% \(n = 1\)$/)).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Legend" })).getByText("Gel (n varies, see the table)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run the missing value" }));
    await waitFor(() => expect(api.startSweep).toHaveBeenCalledWith("p", "enrich", [2], false, undefined, {}));
  });

  it("names a choice sweep's values, and says which scores best against the ground truth", async () => {
    const names = ["Otsu (most images)", "Li (fainter structures)", "Triangle"];
    const scored: Sweep = {
      ...SWEEP,
      setting: "threshold",
      label: "Signal threshold",
      kind: "choice",
      names,
      runs: [0, 1, 2].map((value) => ({ value, path: `/runs/${value}`, job: `j${value}`, status: "succeeded", parent: value === 1, score: value === 2 ? "running" : "succeeded" })),
      means: [0, 1, 2].flatMap((value) => order.map((condition, i) => ({ value, measure: "volume_fraction", condition, mean: (i + 1) / (10 * (value + 1)), sem: 0.01, n: 3 }))),
      contrasts: [0, 1, 2].map((value) => ({ value, measure: "volume_fraction", group_a: "High 1.5%", group_b: "Gel", cliffs_delta: 1, p: 0.002, q: 0.004 })),
      trends: [0, 1, 2].map((value) => ({ value, measure: "volume_fraction", rho: 0.86, p: 0.0003, q: 0.0006, n: 12 })),
      scores: [
        { value: 0, measure: "f1", mean: 0.95, ci_low: 0.93, ci_high: 0.97, n: 8 },
        { value: 1, measure: "f1", mean: 0.8, ci_low: 0.75, ci_high: 0.85, n: 8 },
      ],
    };
    api.sweep.mockResolvedValue(scored);
    wrap(<SweepView path="/runs/1" order={order} control={null} jobs={[]} />);
    expect(await screen.findByRole("heading", { name: "Scored against the ground truth" })).toBeInTheDocument();
    // no best named while Triangle is still being scored
    expect(screen.getByText("1 of 3 scores is still being computed.")).toBeInTheDocument();
    expect(screen.queryByText(/Highest at/)).toBeNull();
    expect(within(screen.getByRole("list", { name: "The runs of this sweep" })).getByText("original")).toBeInTheDocument();
    expect(screen.getByText(/The conclusion \(High 1\.5% highest; trend along the conditions' order ρ > 0\) holds at all 3 values \(Otsu \(most images\), Li \(fainter structures\) and Triangle\)/)).toBeInTheDocument();
    // methods have no order between them: dots with their spread, never a line; the scores with their intervals drawn
    expect(screen.getByRole("img", { name: /^Share of material volume at each signal threshold\. Otsu \(most images\), Gel: / })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Scores against the ground truth at each Signal threshold\. Otsu \(most images\): 0\.950 \(95% CI 0\.930 to 0\.970\)/ })).toBeInTheDocument();
  });

  it("names the best score once every value is scored", async () => {
    const names = ["Otsu (most images)", "Li (fainter structures)"];
    const runs = [0, 1].map((value) => ({ value, path: `/runs/${value}`, job: `j${value}`, status: "succeeded", parent: value === 1, score: "succeeded" }));
    const scores = [
      { value: 0, measure: "f1", mean: 0.95, ci_low: 0.93, ci_high: 0.97, n: 8 },
      { value: 1, measure: "f1", mean: 0.8, ci_low: 0.75, ci_high: 0.85, n: 8 },
    ];
    api.sweep.mockResolvedValue({ ...SWEEP, kind: "choice", names, label: "Signal threshold", runs, means: [], contrasts: [], trends: [], measures: [], scores });
    wrap(<SweepView path="/runs/1" order={order} control={null} jobs={[]} />);
    expect(await screen.findByText(/Highest at Otsu \(most images\): 0\.950 \(95% CI 0\.930 to 0\.970\); the run's own Li \(fainter structures\): 0\.800 .* Their 95% intervals do not overlap\./)).toBeInTheDocument();
  });

  it("says why it cannot be read", async () => {
    api.sweep.mockRejectedValue(new Error("this run has not been repeated at other values"));
    // the run lists its base gel last: a series is read along its order, the base first
    wrap(<SweepView path="/runs/a" order={[...order.slice(1), order[0]!]} control={null} jobs={[]} />);
    expect(await screen.findByText("this run has not been repeated at other values")).toBeInTheDocument();
    expect(api.sweep).toHaveBeenCalledWith("/runs/a", order);
  });
});
