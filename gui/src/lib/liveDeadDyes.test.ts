import { describe, expect, it } from "vitest";
import { namesLiveDead } from "./liveDeadDyes";

describe("channel names that say Live/Dead", () => {
  it("need a live dye and a dead dye, each on its own channel", () => {
    expect(namesLiveDead(["Alexa Fluor 488", "PI"])).toBe(true);
    expect(namesLiveDead(["Calcein AM", "Ethidium homodimer"])).toBe(true);
    expect(namesLiveDead(["DAPI", "Alexa Fluor 647"])).toBe(false);
    expect(namesLiveDead(["FITC"])).toBe(false);
    expect(namesLiveDead(["Pipette"])).toBe(false);
    expect(namesLiveDead([])).toBe(false);
    // a reporter marks cells whatever their state: GFP is no live dye
    expect(namesLiveDead(["GFP", "SYTOX Green"])).toBe(false);
    expect(namesLiveDead(["EGFP", "mCherry"])).toBe(false);
  });
});
