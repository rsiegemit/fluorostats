import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { readableLog } from "./runProgress";
import { RunningView } from "./RunningView";
import { finishedWords, type RunningJob } from "./useRunningJob";

const job = (over: Partial<Job> = {}): Job =>
  ({ id: "j1", kind: "quant3d", label: "Again, saving the objects", status: "running", created: 0, started: 1, finished: null, returncode: null, output_dir: "/o", total: 3, done: 1, error: null, ...over }) as Job;

const run = (over: Partial<RunningJob> = {}): RunningJob =>
  ({ job: job(), plan: null, log: "", missing: false, progress: { done: 1, total: 3, fraction: 1 / 3 }, left: null, now: 10, ...over }) as RunningJob;

describe("the Running screen of a run set up elsewhere", () => {
  it("lists the stacks its log has named, and the next under way, though it has no plan", () => {
    render(<RunningView run={run({ log: "Reading\n  [Gel A] a 1\n  [Gel B/aux] b 2\n" })} onBack={() => {}} onResults={() => {}} />);
    const rows = within(screen.getByRole("table", { name: "Stacks" })).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual(["StackConditionState", "a 1Gel AMeasured", "b 2Gel BMeasured", "The next stackMeasuring"]);
  });

  it("lists nothing before a stopped run named any", () => {
    render(<RunningView run={run({ job: job({ status: "cancelled" }) })} onBack={() => {}} onResults={() => {}} />);
    expect(screen.queryByRole("table", { name: "Stacks" })).toBeNull();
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
