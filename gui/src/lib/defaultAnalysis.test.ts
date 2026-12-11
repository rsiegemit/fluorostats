import { beforeEach, describe, expect, it } from "vitest";
import type { Analysis } from "@/api/types";
import { defaultAnalysis, rememberAnalysis } from "./defaultAnalysis";

const analyses = ["quant3d", "quant2d", "depth", "viability"].map((id) => ({ id, title: id }) as Analysis);

describe("the analysis Explore and Experiment open on", () => {
  beforeEach(() => window.localStorage.clear());

  it("suits the stack: Live/Dead when its channels name a live and a dead dye, else by its planes", () => {
    expect(defaultAnalysis(analyses, 30, ["Alexa Fluor 488", "PI"])?.id).toBe("viability");
    expect(defaultAnalysis(analyses, 30, ["Hoechst 33342", "mCherry"])?.id).toBe("quant3d");
    expect(defaultAnalysis(analyses, 1, ["Ch1"])?.id).toBe("quant2d");
    expect(defaultAnalysis(analyses)?.id).toBe("quant3d");
    expect(defaultAnalysis(analyses.filter((a) => a.id !== "viability"), 30, ["FITC", "PI"])?.id).toBe("quant3d");
  });

  it("is the one last chosen, whatever the stack", () => {
    rememberAnalysis("depth");
    expect(defaultAnalysis(analyses, 30, ["Alexa Fluor 488", "PI"])?.id).toBe("depth");
  });
});
