import { describe, expect, it } from "vitest";
import { analysisGist, datasetName, defaultRunTitle, fmtWhen, runGist, runTitle, sideRunParts } from "./runName";

const job = (over: Partial<Parameters<typeof runTitle>[0]> = {}) => ({ kind: "domains" as const, label: "", source: null, parent: null, ...over });

describe("run names", () => {
  it("names a dataset without the date its folder carries", () => {
    expect(datasetName("/d/Lab Dextran 19.11.2026")).toBe("Lab Dextran");
    expect(datasetName("/d/Gels 2026-11-19/")).toBe("Gels");
    expect(datasetName("/d/Gels_20261119")).toBe("Gels");
    expect(datasetName("/d/19.11.2026")).toBe("19.11.2026");
    expect(datasetName("/d/Plain")).toBe("Plain");
  });

  it("names a new run by its dataset and analysis", () => {
    expect(defaultRunTitle("domains", "Find rounded structures", "/d/Lab Dextran 19.11.2026")).toBe("Lab Dextran — rounded structures");
    expect(defaultRunTitle("domains", "Find rounded structures", null)).toBe("Rounded structures");
    expect(analysisGist("power", "Plan sample size")).toBe("plan sample size");
  });

  it("renames runs that carry the old dated default, and keeps a chosen name", () => {
    const t = "Find rounded structures";
    expect(runTitle(job({ label: "Find rounded structures, 2026-12-08", source: "/d/Lab 19.11.2026" }), t)).toBe("Lab — rounded structures");
    expect(runTitle(job({ label: "Find rounded structures, 2026-12-08" }), t)).toBe(t);
    expect(runTitle(job({ label: "domains" }), t)).toBe(t);
    expect(runTitle(job({ label: "My gels" }), t)).toBe("My gels");
    // a run named only by its analysis (and a number to tell it apart) is named by its dataset too
    expect(runTitle(job({ label: "Rounded structures 3", source: "/d/Lab 19.11.2026" }), t)).toBe("Lab — rounded structures 3");
    expect(runTitle(job({ label: "Find rounded structures", source: "/d/Lab" }), t)).toBe("Lab — rounded structures");
    expect(runTitle(job({ label: "Rounded structures 3" }), t)).toBe("Rounded structures 3");
    expect(runTitle(job({ label: "Rounded structures of gel 3", source: "/d/Lab" }), t)).toBe("Rounded structures of gel 3");
    expect(runTitle({ kind: "power", label: "", source: "/d/x.csv", parent: null }, "Plan sample size")).toBe("Plan sample size");
  });

  it("names the analysis beside a title only when the title does not", () => {
    expect(runGist("Lab — rounded structures", "domains", "Find rounded structures")).toBeNull();
    expect(runGist("My gels", "domains", "Find rounded structures")).toBe("Rounded structures");
  });

  it("splits a side run's label into its tool and what it planned", () => {
    expect(sideRunParts("Plan sample size: Density, A against B", "Plan sample size")).toEqual({ title: "Plan sample size", detail: "Density, A against B" });
    expect(sideRunParts("", "Compare groups")).toEqual({ title: "Compare groups", detail: "" });
  });

  it("says when in one style: relative within a week, a date after", () => {
    const now = new Date(2026, 11, 9, 15, 0);
    const at = (d: Date) => d.getTime() / 1000;
    expect(fmtWhen(at(new Date(2026, 11, 9, 0, 14)), now)).toBe("today 00:14");
    expect(fmtWhen(at(new Date(2026, 11, 8, 22, 58)), now)).toBe("yesterday 22:58");
    expect(fmtWhen(at(new Date(2026, 11, 3, 9, 5)), now)).toBe("Thu 09:05");
    expect(fmtWhen(at(new Date(2026, 10, 19, 9, 5)), now)).toBe("19 Nov 2026");
    expect(fmtWhen(undefined, now)).toBe("—");
  });
});
