import { describe, expect, it } from "vitest";
import { channelOutliers, channelTableWarning, outlierSentence } from "./channels";

const LD = ["Alexa Fluor 488", "PI"];
const stacks = [
  { label: "Day 5 (1)", names: ["DAPI", "Alexa Fluor 647"] },
  { label: "Day 5 (2)", names: LD },
  { label: "Day 5 (3)", names: LD },
  { label: "Day 5 (4)", names: LD },
];

describe("stacks whose channels differ from the rest", () => {
  it("are those unlike what most stacks have", () => {
    expect(channelOutliers(stacks)).toEqual([{ label: "Day 5 (1)", names: ["DAPI", "Alexa Fluor 647"], usual: LD }]);
    expect(outlierSentence(channelOutliers(stacks)[0]!)).toBe(
      "Day 5 (1) has DAPI and Alexa Fluor 647, not Alexa Fluor 488 and PI like the other stacks: its live and dead channels would be wrong.",
    );
  });

  it("are none when the stacks agree, or no channel set is most stacks'", () => {
    expect(channelOutliers(stacks.slice(1))).toEqual([]);
    expect(channelOutliers([stacks[0]!, stacks[1]!])).toEqual([]);
    expect(channelOutliers([])).toEqual([]);
  });

  it("are read from a run's table, live and dead channel names per stack", () => {
    const table = {
      columns: ["group", "stack", "live_channel_name", "dead_channel_name"],
      rows: [["Day 5", "Day 5 (1)", "DAPI", "Alexa Fluor 647"], ...[2, 3, 4].map((i) => ["Day 5", `Day 5 (${i})`, "Alexa Fluor 488", "PI"])],
      truncated: false,
    };
    expect(channelTableWarning(table)).toEqual({
      summary: "1 stack was measured on other channels than the rest",
      detail: "Day 5 (1): live DAPI, dead Alexa Fluor 647 (the other stacks: live Alexa Fluor 488, dead PI).",
    });
    expect(channelTableWarning({ ...table, rows: table.rows.slice(1) })).toBeNull();
    expect(channelTableWarning({ columns: ["stack"], rows: [], truncated: false })).toBeNull();
  });
});
