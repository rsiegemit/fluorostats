import { readRecord } from "./record";

const stack = (t: number) => ({ label: `s t${t}`, path: "/d/A/s.tif", time_point: t });
const time = { name: "time_points", label: "Time-lapse files", kind: "choice", choices: ["first", "max", "each"], choice_labels: { first: "First time point", max: "Maximum over time", each: "Each time point, as a sample" } };
const catalog = [{ id: "depth", title: "Dye penetration with depth", params: [time] }] as never;

// r15 timecourse R15-1: a run of every time point said "Time-lapse files: First time point". Its file now keeps no
// reading of time-lapses (each stack names its time point) and its run_config says "each": the record says that.
describe("a run of each time point of its time-lapses", () => {
  it("says so in its record, as its run_config does, never the form's first time point", () => {
    const config = { tool: "depth", time_points: "each", resolved: { groups: [{ name: "A", stacks: [0, 1, 2].map(stack) }] } };
    const said = readRecord(config, catalog)!.settings.filter((s) => s.key === "time_points");
    expect(said.map((s) => [s.label, s.value])).toEqual([["Time-lapse files", "Each time point, as a sample"]]);
  });
});
