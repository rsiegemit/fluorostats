import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { readableLog } from "./runProgress";
import { RunningNotebook } from "./RunningNotebook";
import { RunningView } from "./RunningView";
import { finishedWords, type RunningJob } from "./useRunningJob";

const job = (over: Partial<Job> = {}): Job =>
  ({ id: "j1", kind: "quant3d", label: "Again, saving the objects", status: "running", created: 0, started: 1, finished: null, returncode: null, output_dir: "/o", total: 3, done: 1, error: null, ...over }) as Job;

const run = (over: Partial<RunningJob> = {}): RunningJob =>
  ({ job: job(), plan: null, noun: "stack", log: "", missing: false, progress: { done: 1, total: 3, fraction: 1 / 3 }, left: null, now: 10, ...over }) as RunningJob;

describe("the Running screen of a run set up elsewhere", () => {
  it("lists the stacks its log has named, and the next under way, though it has no plan", () => {
    render(<RunningView run={run({ log: "Reading\n  [Gel A] a 1\n  [Gel B/aux] b 2\n" })} onBack={() => {}} onResults={() => {}} />);
    const rows = within(screen.getByRole("table", { name: "Stacks" })).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual(["StackConditionState", "a 1Gel AMeasured", "b 2Gel BMeasured", "The next stackMeasuring"]);
  });

  // a one-stack run, as the desktop app wrote its log: the stack's own note, then its line, then the tables take minutes. The row is
  // that stack's, measured; the run is writing, so no "next stack" is under way
  it("lists a one-stack run's stack as measured and no next stack once every stack is named, while the tables are written", () => {
    const log = "Reading HT29 (1 stack)\nnote: background removed from 139 of 180 planes\n  [HT-29] HT29 spheroid\n";
    const writing = run({ job: job({ total: 1, done: 1 }), log, progress: { done: 1, total: 1, fraction: 1 } });
    render(<RunningView run={writing} onBack={() => {}} onResults={() => {}} />);
    const rows = within(screen.getByRole("table", { name: "Stacks" })).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual(["StackConditionState", "HT29 spheroidHT-29Measured"]);
  });

  it("lists the next stack under way while the log has named fewer than the run's total, and the first before any is named", () => {
    const { unmount } = render(<RunningView run={run({ job: job({ total: 2, done: 0 }), log: "Reading\n", progress: { done: 0, total: 2, fraction: 0 } })} onBack={() => {}} onResults={() => {}} />);
    expect(within(screen.getByRole("table", { name: "Stacks" })).getAllByRole("row").map((r) => r.textContent)).toEqual(["StackConditionState", "The first stackMeasuring"]);
    unmount();
    render(<RunningView run={run({ job: job({ total: 2, done: 1 }), log: "  [HT-29] HT29 a\n", progress: { done: 1, total: 2, fraction: 0.5 } })} onBack={() => {}} onResults={() => {}} />);
    expect(within(screen.getByRole("table", { name: "Stacks" })).getAllByRole("row").map((r) => r.textContent)).toEqual(["StackConditionState", "HT29 aHT-29Measured", "The next stackMeasuring"]);
  });

  // Regression (r25 N21): the log names a file it then could not measure; the table said "Measured" with a check
  it("shows a file the run could not measure as failed, with why, never as measured", () => {
    const error = "1 of 3 file(s) could not be measured (failures.csv):\nCtrl/Ctrl3.tif: the measured region is too small: 100 of the 9216 pixels hold a number";
    const log = "Processing images\n  [Ctrl] Ctrl3.tif\n  [Ctrl] Ctrl1.tif\n  [Drug] Drug1.tif\n";
    render(<RunningView run={run({ job: job({ status: "failed", record: true, error }), log })} onBack={() => {}} onResults={() => {}} />);
    const rows = within(screen.getByRole("table", { name: "Stacks" })).getAllByRole("row");
    expect(rows[1]!.textContent).toBe("Ctrl3.tifCtrlCould not be measuredthe measured region is too small: 100 of the 9216 pixels hold a number");
    expect(rows.slice(2).map((r) => r.textContent)).toEqual(["Ctrl1.tifCtrlMeasured", "Drug1.tifDrugMeasured"]);
  });

  // Regression (r29 N37): a run refused before any stack was measured listed every stack the log named as Measured, "6 of 6 measured"
  it("shows every stack of a refused run as one that could not be measured, with the refusal, and none counted", () => {
    const error = "Ctrl1.tif: this stack is a mask, not a picture of the material. No stack could be measured: fix the files that fail (re-export a damaged one), or remove them from the manifest.";
    const log = "Processing\n  [Ctrl/primary] Ctrl1\n  [Drug/primary] Drug1\n";
    const refused = run({ job: job({ status: "failed", error, done: 2, total: 2 }), log, progress: { done: 2, total: 2, fraction: 1 } });
    const { unmount } = render(<RunningView run={refused} onBack={() => {}} onResults={() => {}} />);
    const rows = within(screen.getByRole("table", { name: "Stacks" })).getAllByRole("row");
    // the one cause is said once, in the title's sentence, never on every row as if each stack had it
    expect(rows.slice(1).map((r) => r.textContent)).toEqual(["Ctrl1CtrlCould not be measured", "Drug1DrugCould not be measured"]);
    expect(screen.getAllByText(/this stack is a mask, not a picture of the material/)).toHaveLength(1);
    unmount();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RunningNotebook run={refused} analysisTitle="Bright regions in a material" />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("group", { name: "0 of 2 stacks measured" })).toBeInTheDocument();
  });

  it("says the same in a run's planned table: failed with why, the rest measured", () => {
    const error = "1 of 2 file(s) could not be measured (failures.csv):\nCtrl/Ctrl3.tif: the measured region is too small";
    const planned = ["Ctrl3.tif", "Ctrl1.tif"].map((label, i) => ({ group: "Ctrl", label, name: label, path: `/d/Ctrl/${label}`, color: i }));
    const log = "  [Ctrl] Ctrl3.tif\n  [Ctrl] Ctrl1.tif\n";
    render(<RunningView run={run({ job: job({ status: "failed", record: true, error }), log, plan: { stacks: planned } as RunningJob["plan"] })} onBack={() => {}} onResults={() => {}} />);
    const rows = within(screen.getByRole("table", { name: "Stacks" })).getAllByRole("row");
    expect(rows.slice(1).map((r) => r.textContent)).toEqual(["Ctrl3.tifCtrlCould not be measuredthe measured region is too small", "Ctrl1.tifCtrlMeasured"]);
  });

  it("lists nothing before a stopped run named any", () => {
    render(<RunningView run={run({ job: job({ status: "cancelled" }) })} onBack={() => {}} onResults={() => {}} />);
    expect(screen.queryByRole("table", { name: "Stacks" })).toBeNull();
  });
});

describe("the count of a 2D run (r15 hardcoded G4)", () => {
  it("says its samples are images, on screen and to a screen reader", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RunningNotebook run={run({ job: job({ kind: "quant2d" }), noun: "image" })} analysisTitle="2D coverage" />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("group", { name: "1 of 3 images measured" })).toHaveTextContent("images measured");
    expect(screen.queryByText(/stacks measured/)).toBeNull();
  });
});

describe("the run's end, announced", () => {
  it("counts its samples in the run's own word", () => {
    expect(finishedWords(1, "image")).toBe("Run finished: 1 image measured. Results are open.");
    expect(finishedWords(3, "stack")).toBe("Run finished: 3 stacks measured. Results are open.");
  });
});

describe("the run's log for reading", () => {
  it("says the reader's guess at an unnamed axis in words, once", () => {
    const warning = "/x/io_canonical.py:179: RuntimeWarning: the file labels axes 'IYX'; assuming the unlabelled axis of length 30 is z. If it is not, save the file with all axes named.";
    expect(readableLog(`${warning}\n  notes.warn(\n${warning}\n`)).toBe(
      "Warning: The file names only some of its axes, so its 30 planes are read as depth (z). If they are not, save the file with every axis named.\n",
    );
  });
});
