import { describe, expect, it } from "vitest";
import { analysisGist, datasetName, defaultRunTitle, distinctTitle, fmtDateTime, fmtWhen, runGist, runTitle, sideRunParts, wordCut } from "./runName";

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
    expect(defaultRunTitle("domains", "Bright regions in a material", "/d/Lab Dextran 19.11.2026")).toBe("Lab Dextran — Bright regions");
    expect(defaultRunTitle("domains", "Bright regions in a material", null)).toBe("Bright regions");
    // in the catalog's own case: "Live/Dead viability", never "live/dead"
    expect(defaultRunTitle("viability", "Live/Dead viability", "/d/Gels")).toBe("Gels — Live/Dead viability");
    expect(defaultRunTitle("depth", "Dye penetration with depth", "/d/Gels")).toBe("Gels — Dye penetration");
    expect(defaultRunTitle("quant3d", "3D network and coverage", "/d/Gels")).toBe("Gels — 3D network and coverage");
    expect(analysisGist("power", "Plan sample size")).toBe("Plan sample size");
  });

  it("renames runs that carry the old dated default, and keeps a chosen name", () => {
    const t = "Bright regions in a material";
    expect(runTitle(job({ label: "Bright regions in a material, 2026-12-08", source: "/d/Lab 19.11.2026" }), t)).toBe("Lab — Bright regions");
    expect(runTitle(job({ label: "Bright regions in a material, 2026-12-08" }), t)).toBe(t);
    expect(runTitle(job({ label: "domains" }), t)).toBe(t);
    expect(runTitle(job({ label: "My gels" }), t)).toBe("My gels");
    // a run named only by its analysis (and a number to tell it apart) is named by its dataset too
    expect(runTitle(job({ label: "Bright regions 3", source: "/d/Lab 19.11.2026" }), t)).toBe("Lab — Bright regions 3");
    expect(runTitle(job({ label: "Bright regions in a material", source: "/d/Lab" }), t)).toBe("Lab — Bright regions");
    expect(runTitle(job({ label: "Bright regions 3" }), t)).toBe("Bright regions 3");
    expect(runTitle(job({ label: "Bright regions of gel 3", source: "/d/Lab" }), t)).toBe("Bright regions of gel 3");
    expect(runTitle({ kind: "power", label: "", source: "/d/x.csv", parent: null }, "Plan sample size")).toBe("Plan sample size");
  });

  it("names the analysis beside a title only when the title does not", () => {
    expect(runGist("Lab — Bright regions", "domains", "Bright regions in a material")).toBeNull();
    expect(runGist("My gels", "domains", "Bright regions in a material")).toBe("Bright regions");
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

  it("says date and time together, to tell two runs of one name apart", () => {
    expect(fmtDateTime(new Date(2026, 11, 8, 14, 32).getTime() / 1000)).toBe("8 Dec 2026, 14:32");
    expect(fmtDateTime(null)).toBe("—");
  });
});

describe("a run named like an earlier one", () => {
  it("is told apart by what it is, and numbered only when that is taken too", () => {
    const t = "Lab Gel Dextran — dye penetration";
    expect(distinctTitle(t, [], ["4 h as control"])).toBe(t);
    expect(distinctTitle(t, [t], ["4 h as control", "1 left out"])).toBe(`${t}, 4 h as control, 1 left out`);
    expect(distinctTitle(t, [t, `${t}, 1 left out`], ["1 left out"])).toBe(`${t}, 1 left out 2`);
    // nothing to tell it by: numbered
    expect(distinctTitle(t, [t], [])).toBe(`${t} 2`);
  });
});

describe("a run's name cut on the home screen (design r4 R4-10)", () => {
  it("cuts after a whole word, the same for every run of one sweep", () => {
    expect(wordCut("Hydrogel permability — Dye penetration")).toBe("Hydrogel permability…");
    expect(wordCut("HT29 — 3D network")).toBe("HT29 — 3D network");
    expect(wordCut("Averyveryverylongsinglewordname")).toBe("Averyveryverylongsinglew…");
  });
});
