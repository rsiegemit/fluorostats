import { describe, expect, it } from "vitest";
import { channelSets, channelSetsSentence } from "./channelSets";
import { methodsParagraph } from "./analyses";

const COLUMNS = ["file", "condition", "shape", "channel_used", "volume_fraction"];
const row = (condition: string, shape: string, used: string | number) => [`${condition}.tif`, condition, shape, used, 0.1];

describe("conditions measured on different channels (r13 walk-2 M4)", () => {
  it("names each set of conditions and the channel it was measured on, by place, count and name", () => {
    const rows = [
      row("Stained", "(3, 40, 64, 64)", "1 (Alexa Fluor 488)"),
      row("Stained", "(3, 40, 64, 64)", "1 (Alexa Fluor 488)"),
      row("Dye A", "(2, 40, 64, 64)", "0 (Alexa Fluor 488)"),
      row("Dye B", "(2, 40, 64, 64)", "0 (FITC)"),
      row("Dye B", "(2, 40, 64, 64)", "0 (Alexa Fluor 488)"),
    ];
    const sets = channelSets(COLUMNS, rows, "condition");
    expect(sets).toEqual([
      { place: "channel 2 of 3", names: ["Alexa Fluor 488"], conditions: ["Stained"] },
      { place: "channel 1 of 2", names: ["Alexa Fluor 488"], conditions: ["Dye A"] },
      { place: "channel 1 of 2", names: ["Alexa Fluor 488", "FITC"], conditions: ["Dye B"] },
    ]);
    expect(channelSetsSentence(sets)).toBe(
      "The conditions were measured on different channels or stains: Stained on channel 2 of 3 (Alexa Fluor 488); Dye A on channel 1 of 2 (Alexa Fluor 488); Dye B on channel 1 of 2 (Alexa Fluor 488 and FITC). A difference between conditions measured on different channels or stains may come from the stain, not the samples.",
    );
  });

  it("flags a different stain at the same place, keyed by the channel's name as well as its place (r14 walk-2 L-a)", () => {
    const rows = [row("Live", "(2, 40, 64, 64)", "0 (Calcein)"), row("Immuno", "(2, 40, 64, 64)", "0 (Alexa Fluor 488)"), row("Immuno 2", "(2, 40, 64, 64)", "0 (Alexa Fluor 488)")];
    expect(channelSets(COLUMNS, rows, "condition")).toEqual([
      { place: "channel 1 of 2", names: ["Calcein"], conditions: ["Live"] },
      { place: "channel 1 of 2", names: ["Alexa Fluor 488"], conditions: ["Immuno", "Immuno 2"] },
    ]);
  });

  it("says nothing when every condition shares one channel, or the table does not say", () => {
    const one = [row("A", "(2, 4, 8, 8)", "0 (FITC)"), row("B", "(2, 4, 8, 8)", "0 (FITC)")];
    expect(channelSets(COLUMNS, one, "condition")).toBeNull();
    expect(channelSets(["file", "condition"], [["a", "A"]], "condition")).toBeNull();
    expect(channelSetsSentence(null)).toBe("");
  });

  it("works with unnamed channels, a bare index, no shape, and numbers for condition names", () => {
    const cols = ["condition", "channel_used"];
    const sets = channelSets(cols, [["1", 0], ["2", "1"], ["2", "x"]], "condition");
    expect(channelSetsSentence(sets)).toBe(
      "The conditions were measured on different channels or stains: condition 1 on channel 1; condition 2 on channel 2. A difference between conditions measured on different channels or stains may come from the stain, not the samples.",
    );
  });

  it("is said in the run's Methods", () => {
    const config = { tool: "quant3d", fluorostats_version: "1.0", input_dir: "/d" };
    const said = methodsParagraph(config, undefined, null, [], { mixedChannels: "The conditions were measured on different channels: A on channel 1; B on channel 2." });
    expect(said).toContain("The conditions were measured on different channels: A on channel 1; B on channel 2.");
  });
});
