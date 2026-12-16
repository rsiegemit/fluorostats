import { beforeEach, describe, expect, it } from "vitest";
import type { Analysis } from "@/api/types";
import { datasetChannels, defaultAnalysis, holdsBlanks, rememberAnalysis } from "./defaultAnalysis";

// as the catalog serves them: what each does is in its flags, which the rule reads (never the ids of the suited ones)
const flags: Record<string, Partial<Analysis>> = {
  quant3d: { general: true, planes: "3d" },
  quant2d: { general: true, planes: "2d" },
  depth: { fits_windows: true, planes: "3d" },
  viability: { found_classes: ["live", "dead"], planes: "3d" },
};
const analyses = ["quant3d", "quant2d", "depth", "viability"].map((id) => ({ id, title: id, ...flags[id] }) as Analysis);

describe("the analysis Explore and Experiment open on", () => {
  beforeEach(() => window.localStorage.clear());

  it("suits the stack: Live/Dead when its channels name a live and a dead dye, else by its planes", () => {
    expect(defaultAnalysis(analyses, 30, ["Alexa Fluor 488", "PI"])?.id).toBe("viability");
    expect(defaultAnalysis(analyses, 30, ["Hoechst 33342", "mCherry"])?.id).toBe("quant3d");
    expect(defaultAnalysis(analyses, 1, ["Ch1"])?.id).toBe("quant2d");
    expect(defaultAnalysis(analyses)?.id).toBe("quant3d");
    expect(defaultAnalysis(analyses.filter((a) => a.id !== "viability"), 30, ["FITC", "PI"])?.id).toBe("quant3d");
  });

  it("finds the general analysis of each shape by the catalog's flags, whatever its id (r13 hc N4)", () => {
    const renamed = [
      { id: "any-first", title: "first", planes: null },
      { id: "flat-general", title: "flat", general: true, planes: "2d" },
      { id: "stack-general", title: "stack", general: true, planes: "3d" },
    ] as unknown as Analysis[];
    expect(defaultAnalysis(renamed, 1)?.id).toBe("flat-general");
    expect(defaultAnalysis(renamed, 12)?.id).toBe("stack-general");
    expect(defaultAnalysis(renamed.slice(0, 1), 1)?.id).toBe("any-first");
  });

  it("opens a one-channel z-stack with no-dye stacks beside it on Dye penetration with depth", () => {
    expect(defaultAnalysis(analyses, 40, ["FITC"], true)?.id).toBe("depth");
    expect(defaultAnalysis(analyses, 40, [""], true)?.id).toBe("depth");
    // not without the blanks, not on one plane, not with several channels, and not when the catalog lacks it
    expect(defaultAnalysis(analyses, 40, ["FITC"], false)?.id).toBe("quant3d");
    expect(defaultAnalysis(analyses, 1, ["FITC"], true)?.id).toBe("quant2d");
    expect(defaultAnalysis(analyses, 40, ["DAPI", "Phalloidin"], true)?.id).toBe("quant3d");
    expect(defaultAnalysis(analyses, null, ["FITC"], true)?.id).toBe("quant3d");
    expect(defaultAnalysis(analyses.filter((a) => a.id !== "depth"), 40, ["FITC"], true)?.id).toBe("quant3d");
  });

  it("sees a blank wherever the Explore rail lists one under Blanks: named as having no dye, or just “control” beside the samples", () => {
    const vol = (name: string) => ({ name, path: `/d/Gel 5%/${name}`, kind: "volume" as const });
    expect(holdsBlanks([vol("s1.tif"), vol("no fluo 2.tif")])).toBe(true);
    // a condition folder of dye stacks and a lone "control" stack, as the rail shows it (one rule: looksLikeBlank)
    expect(holdsBlanks([vol("dextran 1.oib"), vol("dextran 2.oib"), vol("control.oib")])).toBe(true);
    // a sample whose name only includes the word is a condition's stack, never a blank
    expect(holdsBlanks([vol("s1.tif"), vol("control 2.tif")])).toBe(false);
    expect(holdsBlanks([vol("s1.tif"), { ...vol("blank"), kind: "folder" as const }])).toBe(false);
    expect(holdsBlanks([])).toBe(false);
  });

  it("reads the dataset's most common channels, never the odd stack opened first", () => {
    const two = ["Alexa Fluor 488", "PI"];
    const odd = ["DAPI", "Alexa Fluor 647"];
    // 13 two-dye stacks and 1 other, the odd one open: the dataset is Live/Dead
    const dataset = [...Array.from({ length: 13 }, () => two), odd];
    expect(datasetChannels(odd, dataset)).toEqual(two);
    expect(defaultAnalysis(analyses, 19, datasetChannels(odd, dataset))?.id).toBe("viability");
    // a tie, nothing read beside it, or stacks whose header names no channel: the open stack's own
    expect(datasetChannels(odd, [two, odd])).toEqual(odd);
    expect(datasetChannels(odd, [])).toEqual(odd);
    expect(datasetChannels(odd, [[], [], [], two, odd, two])).toEqual(two);
  });

  it("is the one last chosen, whatever the stack", () => {
    rememberAnalysis("depth");
    expect(defaultAnalysis(analyses, 30, ["Alexa Fluor 488", "PI"])?.id).toBe("depth");
  });
});
