import { describe, expect, it } from "vitest";
import type { Analysis } from "@/api/types";
import { notSweptText, settingValue, sweepable, SWITCH, type SweptParam } from "./sweepModel";

const param = (over: Partial<SweptParam>): SweptParam => ({ name: "x", label: "X", help: "", kind: "number", default: null, min: null, max: null, step: null, unit: null, choices: null, choice_labels: null, advanced: false, invert: false, ...over });

describe("a switch the catalog marks is repeated off and on (r14 walk-2 L-j)", () => {
  const floor = param({ name: "fit_offset", label: "Fit a background floor", kind: "boolean", default: false, sweep: true });
  const welch = param({ name: "parametric", label: "Also run Welch t-tests", kind: "boolean", default: false });
  const analysis = { id: "depth", params: [floor, welch, param({ name: "n_surface", kind: "integer" })] } as unknown as Analysis;

  it("offers the marked switch as a choice of off and on, never an unmarked one", () => {
    const offered = sweepable(analysis);
    expect(offered.map((p) => p.name)).toEqual(["fit_offset", "n_surface"]);
    expect(offered[0]).toMatchObject({ kind: "choice", choices: SWITCH });
  });

  // r15 walk-6 R15-4: never "each condition has its own" blank, which a run of shared blanks contradicts
  it("says plainly which settings are not repeated, and why", () => {
    const depth = { params: [param({ name: "channel", label: "Dye channel", kind: "channel" }), param({ name: "auc_windows_um", label: "Depth ranges for the area under the curve", kind: "windows" })], uses_blank: true } as unknown as Analysis;
    expect(notSweptText(depth)).toBe(
      "Not repeated here: dye channel, since another channel is another stain, not another way of measuring this one; depth ranges for the area under the curve, since a run reports every range it is given side by side: add the ranges to the run instead; the blanks, chosen in Experiment: run the experiment again with other blanks.",
    );
    expect(notSweptText(analysis)).toBeNull();
  });

  // the same reason for every channel setting is said once, naming them all (r43 design M5c)
  it("says the reason for several channel settings once", () => {
    const quant = { params: [param({ name: "channel", label: "Channel to measure", kind: "channel" }), param({ name: "associate_channel", label: "Distance to a second channel", kind: "channel" })] } as unknown as Analysis;
    const said = notSweptText(quant)!;
    expect(said).toBe("Not repeated here: channel to measure and distance to a second channel, since another channel is another stain, not another way of measuring this one.");
    expect(said.match(/another stain/g)).toHaveLength(1);
  });

  it("reads the run's own state by its name", () => {
    const swept = sweepable(analysis)[0]!;
    expect(settingValue({ fit_offset: true }, swept)).toBe("on");
    expect(settingValue({}, swept)).toBe("off");
  });
});
