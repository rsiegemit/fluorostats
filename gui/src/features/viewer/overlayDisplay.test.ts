import { CHANNEL_COLORS, defaultChannels } from "@/app/store";
import { cssVar } from "@/lib/color";
import { overlayName, overlayOpacity } from "./overlayDisplay";

const title = (kind: string) => `Title of ${kind}`;

describe("overlay legend", () => {
  it("uses the overlay's own label", () => {
    expect(overlayName({ analysis: "domains", label: "Rounded structures (1.5×, ≥ 20 µm)" }, title)).toBe("Rounded structures (1.5×, ≥ 20 µm)");
  });
  it("falls back to the analysis's name", () => {
    expect(overlayName({ analysis: "domains" }, title)).toBe("Title of domains");
    expect(overlayName({ analysis: "viability", label: "  " }, title)).toBe("Title of viability");
  });
  it("reads opacity as fully opaque by default and clamps it", () => {
    expect(overlayOpacity(null)).toBe(1);
    expect(overlayOpacity({})).toBe(1);
    expect(overlayOpacity({ opacity: 0.4 })).toBe(0.4);
    expect(overlayOpacity({ opacity: 2 })).toBe(1);
    expect(overlayOpacity({ opacity: -1 })).toBe(0);
  });
});

describe("channel colours", () => {
  it("never offer the magenta reserved for findings", () => {
    expect(Object.keys(CHANNEL_COLORS)).not.toContain("magenta");
    for (const token of Object.values(CHANNEL_COLORS)) expect(cssVar(token).toLowerCase()).not.toBe(cssVar("--found").toLowerCase());
  });
  it("default to green, cyan, yellow, then blue and red", () => {
    expect(defaultChannels(5).map((c) => c.color)).toEqual(["green", "cyan", "yellow", "blue", "red"]);
    expect(defaultChannels(1)[0]!.color).toBe("gray");
  });
  it("take a channel's colour from its dye when the file names it, its place otherwise", () => {
    expect(defaultChannels(2, ["DAPI", "GFP"]).map((c) => c.color)).toEqual(["blue", "green"]);
    expect(defaultChannels(3, ["Alexa Fluor 488", "Propidium iodide", "Hoechst 33342"]).map((c) => c.color)).toEqual(["green", "red", "blue"]);
    // unnamed channels keep their place's colour; two dyes of one colour do not share it
    expect(defaultChannels(2, ["Ch1", "Ch2"]).map((c) => c.color)).toEqual(["green", "cyan"]);
    expect(defaultChannels(2, ["FITC", "GFP"]).map((c) => c.color)).toEqual(["green", "cyan"]);
    expect(defaultChannels(1, ["DAPI"])[0]!.color).toBe("gray");
  });
});
