import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { defaultRun, groupRuns, runHeading, runLabel, runStart, todayText, topRuns } from "./runLabel";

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

describe("the day's count", () => {
  const now = new Date(2026, 11, 9, 12, 0);
  const at = (h: number, day = 9) => new Date(2026, 11, day, h, 0).getTime() / 1000;
  const run = job({ id: "run", created: at(11), started: at(11) });
  const side = (id: string) => job({ id, kind: "power", parent: "run", created: at(11), started: at(11) });

  it("counts the runs the list shows, and only those: a side analysis listed under its run is not one (r10 walk-1 L7)", () => {
    expect(todayText([run, side("p1"), side("p2")], now)).toBe("1 run today");
    expect(todayText([run, job({ id: "b", created: at(9), started: at(9) })], now)).toBe("2 runs today");
    expect(todayText([job({ id: "old", created: at(9, 8), started: at(9, 8) })], now)).toBe("");
    expect(todayText([run, side("p1")], now)).toBe("1 run today");
  });

  it("dates a run by when it started, the time every screen shows", () => {
    expect(runStart(job({ created: 5, started: 9 }))).toBe(9);
    expect(runStart(job({ created: 5, started: null }))).toBe(5);
  });
});

describe("runs and their side runs", () => {
  const plan = job({ id: "plan", kind: "power", parent: "run", total: null, label: "Plan sample size: Density, A against B" });
  const run = job({ id: "run", label: "Bright regions in a material, 2026-12-08", source: "/d/Lab Dextran 19.11.2026" });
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

  it("lists no plan without its run: a board's sample-size plan is never a run of its own (r10 injection U8)", () => {
    const lone = job({ id: "lone", kind: "power", parent: null });
    expect(groupRuns([lone, run, orphan])).toEqual([
      { run, side: [] },
      { run: orphan, side: [] },
    ]);
    expect(topRuns([lone])).toEqual([]);
  });

  it("opens Results on the newest analysis run, never on a side run", () => {
    expect(defaultRun([plan, run, old])?.id).toBe("run");
    expect(defaultRun([plan])).toBeUndefined();
    // a request for one kind of run (scoring needs a 2D or 3D run) opens the newest of that kind
    expect(defaultRun([plan, run, old], ["domains"])?.id).toBe("run");
    expect(defaultRun([plan, run, old], ["quant3d"])).toBeUndefined();
  });

  it("names a run by its dataset with one detail line, and a side run by what it planned", () => {
    expect(runLabel(run, "Bright regions in a material")).toEqual({ title: "Lab Dextran — Bright regions", detail: "15 stacks" });
    expect(runLabel(old, "Dye penetration with depth")).toEqual({ title: "Gels", detail: "Dye penetration · 15 stacks" });
    expect(runLabel(job({ total: 1, label: "One" }), "Bright regions in a material").detail).toBe("Bright regions · 1 stack");
    expect(runLabel(plan, "Plan sample size")).toEqual({ title: "Plan sample size", detail: "Density, A against B" });
  });

  // Regression (r23 N16): 4 containers of 3 images each measured 12; the list said "4 stacks", the files it counts
  it("counts the images a run measured, as its record lists them, not the files it read", () => {
    expect(runLabel(job({ total: 4, measured: 12, label: "Series" }), "3D network and coverage").detail).toBe("Bright regions · 12 stacks");
    expect(runLabel(job({ total: 4, measured: 1, label: "Series" }), "3D network and coverage").detail).toBe("Bright regions · 1 stack");
    expect(runLabel(job({ total: 4, measured: null, label: "Series" }), "3D network and coverage").detail).toBe("Bright regions · 4 stacks");
  });

  it("counts a 2D run's samples as images (r15 hardcoded G4)", () => {
    expect(runLabel(job({ total: 21, label: "Pictures" }), "2D coverage", "image").detail).toMatch(/ · 21 images$/);
    expect(runLabel(job({ total: 1, label: "One" }), "2D coverage", "image").detail).toMatch(/ · 1 image$/);
  });
});

// Regression (r14 paper L1): a trend's Record said "Title Trend" while its header said what the trend was of
describe("a run's one name, as its header and Record give it", () => {
  it("names a side run in full, never by its kind alone", () => {
    expect(runHeading(job({ kind: "stats", label: "Trend: 2 measures across 4 h → 72 h" }), "Compare groups")).toBe("Trend: 2 measures across 4 h → 72 h");
    expect(runHeading(job({ kind: "stats", label: "" }), "Compare groups")).toBe("Compare groups");
    expect(runHeading(job({ kind: "domains", label: "Lab gel — Bright regions" }), "Bright regions")).toBe("Lab gel — Bright regions");
  });
});
