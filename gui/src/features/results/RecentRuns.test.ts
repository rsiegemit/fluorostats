import { describe, expect, it } from "vitest";
import { nameParts, runDetailLine } from "./RecentRuns";

const at = (d: Date) => d.getTime() / 1000;
// years back, so "the day" never reads "today" or a weekday whenever the test runs
const job = (started: Date, source: string | null = "/data/Gel HUVEC") => ({ source, started: at(started), created: at(started) });

// "Find rounded structures, 2026-12-08" three times on Home, with nothing to tell the runs apart
describe("a listed run's second line", () => {
  const first = job(new Date(2020, 11, 8, 14, 32));
  it("says the day, as before, for a run whose name is its own", () => {
    expect(runDetailLine(first, "Gel HUVEC — Live/Dead", "4 stacks", null, false)).toBe("4 stacks · 8 Dec 2020");
  });
  it("adds its dataset and the time it started when another run has the same name", () => {
    expect(runDetailLine(first, "Find rounded structures, 2020-12-08", "3 stacks", null, true)).toBe("3 stacks · Gel HUVEC · 8 Dec 2020, 14:32");
    expect(runDetailLine(job(new Date(2020, 11, 8, 9, 5)), "Find rounded structures, 2020-12-08", "3 stacks", "Stopped", true)).toBe("3 stacks · Gel HUVEC · Stopped · 8 Dec 2020, 09:05");
  });
  it("leaves the dataset out when the name already says it, and when the run read none", () => {
    expect(runDetailLine(first, "Gel HUVEC — Bright regions", "", null, true)).toBe("8 Dec 2020, 14:32");
    expect(runDetailLine(job(new Date(2020, 11, 8, 14, 32), null), "Plan sample size", "", null, true)).toBe("8 Dec 2020, 14:32");
  });
});

describe("a run's name on the home screen (design r3 R3-18)", () => {
  it("keeps what sets a sweep's runs apart whole, the run's name giving way first", () => {
    expect(nameParts("Hydrogel permability — Dye penetration · Surface slices to normalise by 5")).toEqual(["Hydrogel permability — Dye penetration", " · Surface slices to normalise by 5"]);
    expect(nameParts("HT29 — 3D network and coverage")).toEqual(["HT29 — 3D network and coverage", ""]);
  });
});
