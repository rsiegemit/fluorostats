import { describe, expect, it } from "vitest";
import { dyeMismatch } from "./requests";

const liveDead = { title: "Live/Dead viability", found_classes: ["live", "dead"] } as Parameters<typeof dyeMismatch>[0];
const other = { title: "3D network", found_classes: ["found"] } as Parameters<typeof dyeMismatch>[0];
const auto = { live_channel: null, dead_channel: null };

describe("a viability is never computed from stains that are none (r14 walk-2 L-c)", () => {
  it("says why on a stack whose named channels hold no dead stain", () => {
    expect(dyeMismatch(liveDead, "immuno.oib", ["Alexa Fluor 405", "Alexa Fluor 488", "Alexa Fluor 568"], auto)).toEqual({
      message: "No channel of immuno.oib is named for a dead stain (Alexa Fluor 405, Alexa Fluor 488, Alexa Fluor 568), so no viability is computed from it.",
      fix: "Choose the dead channel under Settings if the stack is a Live/Dead stain, or an analysis of other stains.",
    });
    expect(dyeMismatch(liveDead, "n.tif", ["Phalloidin", "Ki-67"], auto)?.fix).toMatch(/^Choose the live and dead channels under Settings/);
  });

  it("computes when the stains are named, by any name the engine reads (a dye, a laser line, a colour)", () => {
    expect(dyeMismatch(liveDead, "a.oib", ["Calcein AM", "Propidium iodide"], auto)).toBeNull();
    expect(dyeMismatch(liveDead, "b.oib", ["488 nm", "561 nm"], auto)).toBeNull();
    expect(dyeMismatch(liveDead, "c.oib", ["Green", "Red"], auto)).toBeNull();
  });

  it("computes when a channel is unnamed or named only by its place, as its stain is unknown", () => {
    expect(dyeMismatch(liveDead, "a.tif", ["", ""], auto)).toBeNull();
    expect(dyeMismatch(liveDead, "a.tif", ["CH0", "CH1"], auto)).toBeNull();
    expect(dyeMismatch(liveDead, "a.tif", ["Alexa Fluor 488", "C2"], auto)).toBeNull();
    expect(dyeMismatch(liveDead, "a.tif", undefined, auto)).toBeNull();
  });

  it("computes when the role's channel was chosen in the settings, and for any other analysis", () => {
    expect(dyeMismatch(liveDead, "immuno.oib", ["Alexa Fluor 405", "Alexa Fluor 488", "Alexa Fluor 568"], { live_channel: null, dead_channel: 2 })).toBeNull();
    expect(dyeMismatch(other, "immuno.oib", ["Alexa Fluor 405", "Alexa Fluor 488"], auto)).toBeNull();
  });
});
