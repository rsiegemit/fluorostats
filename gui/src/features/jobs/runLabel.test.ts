import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { defaultRun, groupRuns, runLabel, runStart, todayText, topRuns } from "./runLabel";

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

  it("counts the runs the list shows, and names the side analyses under them apart", () => {
    expect(todayText([run, side("p1"), side("p2")], now)).toBe("1 run and 2 side analyses today");
    expect(todayText([run, job({ id: "b", created: at(9), started: at(9) })], now)).toBe("2 runs today");
    expect(todayText([job({ id: "old", created: at(9, 8), started: at(9, 8) })], now)).toBe("");
    expect(todayText([run, side("p1")], now)).toBe("1 run and 1 side analysis today");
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

  it("opens Results on the newest analysis run, never on a side run", () => {
    expect(defaultRun([plan, run, old])?.id).toBe("run");
    expect(defaultRun([plan])).toBeUndefined();
    // a request for one kind of run (scoring needs a 2D or 3D run) opens the newest of that kind
    expect(defaultRun([plan, run, old], ["domains"])?.id).toBe("run");
    expect(defaultRun([plan, run, old], ["quant3d"])).toBeUndefined();
  });

  it("names a run by its dataset with one detail line, and a side run by what it planned", () => {
    expect(runLabel(run, "Bright regions in a material")).toEqual({ title: "Lab Dextran — bright regions", detail: "15 stacks" });
    expect(runLabel(old, "Dye penetration with depth")).toEqual({ title: "Gels", detail: "Dye penetration · 15 stacks" });
    expect(runLabel(job({ total: 1, label: "One" }), "Bright regions in a material").detail).toBe("Bright regions · 1 stack");
    expect(runLabel(plan, "Plan sample size")).toEqual({ title: "Plan sample size", detail: "Density, A against B" });
  });
});
