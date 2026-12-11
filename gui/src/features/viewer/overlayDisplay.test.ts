import { CHANNEL_COLORS, defaultChannels } from "@/app/store";
import { cssVar } from "@/lib/color";
import { foundClasses, overlayKey, overlayName, overlayOpacity } from "./overlayDisplay";

const title = (kind: string) => `Title of ${kind}`;

describe("overlay legend", () => {
  it("uses the overlay's own label", () => {
    expect(overlayName({ analysis: "domains", label: "Bright regions (1.5×, ≥ 20 µm)" }, title)).toBe("Bright regions (1.5×, ≥ 20 µm)");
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

describe("found classes", () => {
  it("draws live in the pale green ink and dead in the magenta, as the dyes glow and the saved projections draw them", () => {
    expect(foundClasses(["live", "dead"])).toEqual([
      { label: 1, name: "Live", token: "--found-2" },
      { label: 2, name: "Dead", token: "--found" },
    ]);
    // the same classes are the same list, so a component's effects do not run again
    expect(foundClasses(["live", "dead"])).toBe(foundClasses(["live", "dead"]));
  });
  it("keys an overlay of two classes' pixels in both masks as Both, in both inks; one class needs no key", () => {
    expect(overlayKey(["live", "dead"])).toEqual([
      { name: "Live", swatch: "var(--found-2)" },
      { name: "Dead", swatch: "var(--found)" },
      { name: "Both", swatch: "conic-gradient(var(--found-2) 0 50%, var(--found) 0)" },
    ]);
    expect(overlayKey(["found"])).toEqual([]);
  });
  it("draws one class, or a catalog not loaded yet, in the one found ink, unnamed: its structures are not classes", () => {
    for (const classes of [["found"] as const, undefined]) expect(foundClasses(classes)).toEqual([{ label: null, name: null, token: "--found" }]);
  });
  it("never offers a found ink as a channel colour", () => {
    const found = ["--found", "--found-2"].map((t) => cssVar(t).toLowerCase());
    for (const token of Object.values(CHANNEL_COLORS)) expect(found).not.toContain(cssVar(token).toLowerCase());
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
  it("show transmitted light grey, far red in its own colour, and use no colour twice while one is free", () => {
    const six = defaultChannels(6, ["DAPI", "Alexa Fluor 488", "Cy3", "Cy5", "SiR-actin", "Brightfield"]).map((c) => c.color);
    expect(six).toEqual(["blue", "green", "red", "violet", "cyan", "gray"]);
    expect(defaultChannels(3, ["SYTOX Green", "DRAQ7", "Calcein-AM"]).map((c) => c.color)).toEqual(["green", "violet", "cyan"]);
    expect(defaultChannels(2, ["488 nm", "561 nm"]).map((c) => c.color)).toEqual(["green", "red"]);
    expect(defaultChannels(2, ["Ex561/Em610", "640 nm"]).map((c) => c.color)).toEqual(["red", "violet"]);
    expect(defaultChannels(2, ["DIC", "GFP"]).map((c) => c.color)).toEqual(["gray", "green"]);
    // eight unnamed channels take eight colours; a ninth repeats only once every colour is used
    const nine = defaultChannels(9).map((c) => c.color);
    expect(new Set(nine.slice(0, 8)).size).toBe(8);
    expect(nine[8]).toBe("green");
  });
});
