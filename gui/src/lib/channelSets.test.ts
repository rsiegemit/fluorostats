import { describe, expect, it } from "vitest";
import { channelSets, channelSetsSentence } from "./channelSets";
import { methodsParagraph } from "./analyses";

const COLUMNS = ["file", "condition", "shape", "channel_used", "volume_fraction"];
const row = (condition: string, shape: string, used: string | number) => [`${condition}.tif`, condition, shape, used, 0.1];
const rows = (condition: string, n: number, shape: string, used: string | number) => Array.from({ length: n }, () => row(condition, shape, used));
const WHY = "These conditions were imaged with different stain sets, so one channel may not show the same thing in each, and a difference between them may come from the stain, not the samples.";

// an immunostain (Alexa Fluor 405/488/568, measured on 488: channel 2 of 3) beside Live/Dead stains (Alexa Fluor 488/PI,
// measured on 488: channel 1 of 2), one condition holding both, as a 3D-network run's table records them
const IMMUNO = "(3, 40, 64, 64)";
const LIVE_DEAD = "(2, 40, 64, 64)";
const mixedStains = (fitc: boolean) => [
  ...rows("Gel 1D", 3, LIVE_DEAD, "0 (Alexa Fluor 488)"),
  ...rows("Gel 7D", 3, LIVE_DEAD, "0 (Alexa Fluor 488)"),
  ...rows("Middle", 9, LIVE_DEAD, "0 (Alexa Fluor 488)"),
  ...rows("Middle", 6, IMMUNO, "1 (Alexa Fluor 488)"),
  ...rows("Immuno 14D", 4, IMMUNO, "1 (Alexa Fluor 488)"),
  ...(fitc ? [row("Blend 1D", LIVE_DEAD, "0 (FITC)")] : []),
];

describe("conditions measured on different channel sets (r13 walk-2 M4, r15 depth walk R1)", () => {
  it("flags an immunostain beside a Live/Dead stain on one dye, each condition with only its own channels", () => {
    const sets = channelSets(COLUMNS, mixedStains(false), "condition");
    expect(sets).toEqual([
      { channels: [{ place: "channel 1 of 2", names: ["Alexa Fluor 488"], stacks: 6 }], conditions: ["Gel 1D", "Gel 7D"] },
      {
        channels: [
          { place: "channel 1 of 2", names: ["Alexa Fluor 488"], stacks: 9 },
          { place: "channel 2 of 3", names: ["Alexa Fluor 488"], stacks: 6 },
        ],
        conditions: ["Middle"],
      },
      { channels: [{ place: "channel 2 of 3", names: ["Alexa Fluor 488"], stacks: 4 }], conditions: ["Immuno 14D"] },
    ]);
    expect(channelSetsSentence(sets)).toBe(
      `The conditions were measured on different channels or stains: Gel 1D and Gel 7D on channel 1 of 2 (Alexa Fluor 488); Middle on channel 1 of 2 (Alexa Fluor 488) in 9 stacks and channel 2 of 3 (Alexa Fluor 488) in 6 stacks; Immuno 14D on channel 2 of 3 (Alexa Fluor 488). ${WHY}`,
    );
  });

  it("flags it the same with a FITC-named stack among them, that stack's condition apart", () => {
    const sets = channelSets(COLUMNS, mixedStains(true), "condition");
    expect(sets?.map((s) => s.conditions)).toEqual([["Gel 1D", "Gel 7D"], ["Middle"], ["Immuno 14D"], ["Blend 1D"]]);
    expect(channelSetsSentence(sets)).toContain("Blend 1D on channel 1 of 2 (FITC).");
  });

  it("says nothing when conditions mix two- and three-channel stacks of one dye but each shares a set with every other (r14 quant walk)", () => {
    const mixed = [
      ...rows("1-G1", 3, IMMUNO, "1 (Alexa Fluor 488)"),
      row("1-G1", LIVE_DEAD, "0 (Alexa Fluor 488)"),
      ...rows("2-G38", 4, IMMUNO, "1 (Alexa Fluor 488)"),
      ...rows("5-G4", 3, IMMUNO, "1 (Alexa Fluor 488)"),
      row("5-G4", LIVE_DEAD, "0 (Alexa Fluor 488)"),
    ];
    expect(channelSets(COLUMNS, mixed, "condition")).toBeNull();
  });

  // r16 depth D-3: stain-first and dye-first stacks of one two-channel stain set measure the same dye
  it("says nothing when the same dye is measured at another place among as many channels", () => {
    const reordered = [...rows("Matrigel", 3, LIVE_DEAD, "1 (TRITC-dextran 70 kDa)"), ...rows("Collagen", 3, LIVE_DEAD, "0 (TRITC-dextran 70 kDa)")];
    expect(channelSets(COLUMNS, reordered, "condition")).toBeNull();
    // another number of channels is another stain set, as before
    expect(channelSets(COLUMNS, [...reordered, ...rows("Immuno", 3, IMMUNO, "1 (TRITC-dextran 70 kDa)")], "condition")).not.toBeNull();
  });

  it("says nothing when every condition measured the same dye at the same two places", () => {
    const both = ["A", "B"].flatMap((c) => [row(c, IMMUNO, "1 (Alexa Fluor 488)"), row(c, LIVE_DEAD, "0 (Alexa Fluor 488)")]);
    expect(channelSets(COLUMNS, both, "condition")).toBeNull();
  });

  it("flags a different dye at the same place (r14 walk-2 L-a)", () => {
    const sets = channelSets(COLUMNS, [row("Live", LIVE_DEAD, "0 (Calcein)"), row("Immuno", LIVE_DEAD, "0 (Alexa Fluor 488)"), row("Immuno 2", LIVE_DEAD, "0 (Alexa Fluor 488)")], "condition");
    expect(sets).toEqual([
      { channels: [{ place: "channel 1 of 2", names: ["Calcein"], stacks: 1 }], conditions: ["Live"] },
      { channels: [{ place: "channel 1 of 2", names: ["Alexa Fluor 488"], stacks: 2 }], conditions: ["Immuno", "Immuno 2"] },
    ]);
  });

  it("compares unnamed channels by place alone, and any channel so when one is unnamed", () => {
    const unnamed = [row("A", LIVE_DEAD, 0), row("B", LIVE_DEAD, "0"), row("C", IMMUNO, 1)];
    expect(channelSetsSentence(channelSets(COLUMNS, unnamed, "condition"))).toBe(`The conditions were measured on different channels or stains: A and B on channel 1 of 2; C on channel 2 of 3. ${WHY}`);
    expect(channelSets(COLUMNS, [row("A", LIVE_DEAD, 0), row("B", LIVE_DEAD, 0)], "condition")).toBeNull();
    const some = [row("A", LIVE_DEAD, "0 (FITC)"), row("B", LIVE_DEAD, 0), row("C", IMMUNO, "1 (FITC)")];
    expect(channelSets(COLUMNS, some, "condition")).toEqual([
      { channels: [{ place: "channel 1 of 2", names: ["FITC"], stacks: 2 }], conditions: ["A", "B"] },
      { channels: [{ place: "channel 2 of 3", names: ["FITC"], stacks: 1 }], conditions: ["C"] },
    ]);
  });

  it("says nothing when every condition shares one channel, or the table does not say", () => {
    const one = [row("A", LIVE_DEAD, "0 (FITC)"), row("B", LIVE_DEAD, "0 (FITC)")];
    expect(channelSets(COLUMNS, one, "condition")).toBeNull();
    expect(channelSets(["file", "condition"], [["a", "A"]], "condition")).toBeNull();
    expect(channelSetsSentence(null)).toBe("");
  });

  it("works with a bare index, no shape and numbers for condition names, and leaves out its lead for a notice", () => {
    const sets = channelSets(["condition", "channel_used"], [["1", 0], ["2", "1"], ["2", "x"]], "condition");
    expect(channelSetsSentence(sets)).toBe(`The conditions were measured on different channels or stains: condition 1 on channel 1; condition 2 on channel 2. ${WHY}`);
    expect(channelSetsSentence(sets, false)).toBe(`Condition 1 on channel 1; condition 2 on channel 2. ${WHY}`);
  });

  it("is said in the run's Methods", () => {
    const config = { tool: "quant3d", fluorostats_version: "1.0", input_dir: "/d" };
    const said = methodsParagraph(config, undefined, null, [], { mixedChannels: "The conditions were measured on different channels: A on channel 1; B on channel 2." });
    expect(said).toContain("The conditions were measured on different channels: A on channel 1; B on channel 2.");
  });
});
