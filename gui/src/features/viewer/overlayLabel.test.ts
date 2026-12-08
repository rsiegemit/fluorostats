import { CHANNEL_COLORS, defaultChannels } from "@/app/store";
import { overlayLabel, overlayOpacity } from "./overlayLabel";

describe("overlay legend", () => {
  it("uses the overlay's own label", () => {
    expect(overlayLabel({ analysis: "domains", label: "Rounded structures (1.5×, ≥ 20 µm)" })).toBe("Rounded structures (1.5×, ≥ 20 µm)");
  });
  it("falls back to the analysis's plain name", () => {
    expect(overlayLabel({ analysis: "domains" })).toBe("Find rounded structures");
    expect(overlayLabel({ analysis: "viability", label: "  " })).toBe("Live/Dead viability");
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
    for (const hex of Object.values(CHANNEL_COLORS)) expect(hex.toLowerCase()).not.toBe("#ff4fc4");
  });
  it("default to green, cyan, yellow, then blue and red", () => {
    expect(defaultChannels(5).map((c) => c.color)).toEqual(["green", "cyan", "yellow", "blue", "red"]);
    expect(defaultChannels(1)[0]!.color).toBe("gray");
  });
});
