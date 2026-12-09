import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { defaultRun, groupRuns, runLabel, topRuns } from "./runLabel";

const job = (over: Partial<Job>): Job => ({
  id: "x",
  kind: "domains",
  label: "",
  status: "succeeded",
  created: 0,
  started: 0,
  finished: 1,
  returncode: 0,
  output_dir: "/o",
  total: 15,
  done: 15,
  error: null,
  ...over,
});

describe("runs and their side runs", () => {
  const plan = job({ id: "plan", kind: "power", parent: "run", total: null, label: "Plan sample size: Density, A against B" });
  const run = job({ id: "run", label: "Find rounded structures, 2026-12-08", source: "/d/Lab Dextran 19.11.2026" });
  const old = job({ id: "old", kind: "depth", label: "Gels" });
  const orphan = job({ id: "orphan", kind: "stats", parent: "gone" });

  it("lists only the runs themselves where side runs would crowd them (the palette, the jobs list)", () => {
    expect(topRuns([plan, run, plan, old, orphan])).toEqual([run, old, orphan]);
  });

  it("lists a plan under the run it planned from, and an orphan on its own", () => {
    expect(groupRuns([plan, run, old, orphan])).toEqual([
      { run, side: [plan] },
      { run: old, side: [] },
      { run: orphan, side: [] },
    ]);
  });

  it("opens Results on the newest analysis run, never on a side run", () => {
    expect(defaultRun([plan, run, old])?.id).toBe("run");
    expect(defaultRun([plan])).toBeUndefined();
  });

  it("names a run by its dataset with one detail line, and a side run by what it planned", () => {
    expect(runLabel(run, "Find rounded structures")).toEqual({ title: "Lab Dextran — rounded structures", detail: "15 stacks" });
    expect(runLabel(old, "Dye penetration with depth")).toEqual({ title: "Gels", detail: "Dye penetration · 15 stacks" });
    expect(runLabel(job({ total: 1, label: "One" }), "Find rounded structures").detail).toBe("Rounded structures · 1 stack");
    expect(runLabel(plan, "Plan sample size")).toEqual({ title: "Plan sample size", detail: "Density, A against B" });
  });
});
