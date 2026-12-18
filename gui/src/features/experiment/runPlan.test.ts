import { describe, expect, it } from "vitest";
import type { Analysis, Param } from "@/api/types";
import { checkingText, estimateText, rememberRun, runTime } from "./runEstimate";
import { makePlan, settingValue } from "./runPlan";
import { emptyDraft, reducer } from "./model";

const param = (over: Partial<Param>): Param => ({
  name: "x",
  label: "X",
  help: "",
  kind: "number",
  default: null,
  min: null,
  max: null,
  step: null,
  unit: null,
  choices: null,
  choice_labels: null,
  advanced: false,
  invert: false,
  ...over,
});

const channels = [
  { index: 0, name: "Tracer, AF488", display_min: 0, display_max: 1 },
  { index: 1, name: "DAPI", display_min: 0, display_max: 1 },
];

describe("a run's settings in words", () => {
  it("names choices, channels, units, switches and windows", () => {
    expect(settingValue(param({ unit: "µm" }), 20, channels)).toBe("20 µm");
    expect(settingValue(param({}), 1.5, channels)).toBe("1.5");
    expect(settingValue(param({ kind: "channel" }), 0, channels)).toBe("Tracer, AF488");
    expect(settingValue(param({ kind: "channel" }), 3, channels)).toBe("Channel 4");
    expect(settingValue(param({ kind: "choice", choice_labels: { detect: "Detect automatically" } }), "detect", channels)).toBe("Detect automatically");
    expect(settingValue(param({ kind: "choice" }), "mean", channels)).toBe("mean");
    expect(settingValue(param({ kind: "boolean" }), true, channels)).toBe("On");
    // Regression (M3): a switch shown inverted ("Measure network branches" for --no-skeleton) is held in the sense shown
    expect(settingValue(param({ kind: "boolean", invert: true }), true, channels)).toBe("On");
    expect(settingValue(param({ kind: "boolean", invert: true, default: true }), undefined, channels)).toBe("On");
    expect(settingValue(param({ kind: "windows" }), [[0, 100], "full"], channels)).toMatch(/0.100.*full/);
    expect(settingValue(param({ kind: "choices" }), ["a", "b"], channels)).toBe("a, b");
    expect(settingValue(param({ kind: "text" }), null, channels)).toBe("Automatic");
    expect(settingValue(param({ kind: "numbers" }), { a: 1 }, channels)).toBe('{"a":1}');
  });

  it("plans a run: its stacks with their conditions, its main settings and its control", () => {
    let d = reducer(emptyDraft(), { type: "addCondition", name: "Gelatin" });
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/g/dextran 1.oib"] });
    d = reducer(d, { type: "setControl", id: d.conditions[0]!.id });
    const analysis = {
      id: "domains",
      title: "Bright regions",
      input: "manifest",
      stack_figures: true,
      params: [param({ name: "enrich", label: "Brighter by" }), param({ name: "deep", label: "Deep", advanced: true })],
    } as Analysis;
    const plan = makePlan({ jobId: "j1", analysis, title: "Run", draft: d, settings: { enrich: 1.5, channel: 1 }, channels });
    expect(plan.stacks).toEqual([{ group: "Gelatin", label: "dextran 1", name: "dextran 1", path: "/g/dextran 1.oib", color: d.conditions[0]!.color, hex: expect.stringMatching(/^#[0-9a-f]{6}$/) }]);
    expect(plan.settings).toEqual([{ label: "Brighter by", value: "1.5" }]);
    // a setting under "more settings" the user turned on is part of the run, and said (r8 cells N10)
    const deep = makePlan({ jobId: "j3", analysis: { ...analysis, params: [...analysis.params.slice(0, 1), param({ name: "deep", label: "Live and dead by depth", kind: "boolean", default: false, advanced: true })] }, title: "Run", draft: d, settings: { enrich: 1.5, deep: true }, channels });
    expect(deep.settings).toEqual([{ label: "Brighter by", value: "1.5" }, { label: "Live and dead by depth", value: "On" }]);
    // every switch that is on is said, one on by default under "more settings" too; one off at its default is not
    const onByDefault = param({ name: "fill_holes", label: "Fill holes", kind: "boolean", default: true, advanced: true });
    const offByDefault = param({ name: "quiet", label: "Quiet", kind: "boolean", default: false, advanced: true });
    const both = makePlan({ jobId: "j5", analysis: { ...analysis, params: [...analysis.params.slice(0, 1), onByDefault, offByDefault] }, title: "Run", draft: d, settings: { enrich: 1.5 }, channels });
    expect(both.settings).toEqual([{ label: "Brighter by", value: "1.5" }, { label: "Fill holes", value: "On" }]);
    // the voxel size limit a limit in µm³ replaced is not said, as the Record has it
    const sizes = [param({ name: "min_size", label: "Ignore specks smaller than", kind: "integer", default: 64 }), param({ name: "min_size_um3", label: "Ignore specks smaller than (volume)", default: 0, unit: "µm³" })];
    const um3 = makePlan({ jobId: "j6", analysis: { ...analysis, params: sizes }, title: "Run", draft: d, settings: { min_size: 64, min_size_um3: 50 }, channels });
    // the size in µm³ by its row's name, the value saying the unit: "(volume)" and "µm³" were both said (the Repeat menu's naming)
    expect(um3.settings).toEqual([{ label: "Ignore specks smaller than", value: "50\u202fµm³" }]);
    expect(plan).toMatchObject({ control: "Gelatin", channel: 1, figures: true, kind: "domains" });
    const folder = makePlan({ jobId: "j2", analysis: { ...analysis, id: "quant3d", input: "folder", stack_figures: false }, title: "", draft: emptyDraft(), settings: {}, channels: [] });
    expect(folder).toMatchObject({ stacks: [], control: null, channel: 0, figures: false });
    // a folder analysis on the experiment's conditions: they decide the conditions, never "Condition comes from: Folder"
    const from = param({ name: "condition_from", label: "Condition comes from", kind: "choice", choice_labels: { parent: "Folder the file is in" } });
    const sheet = { ...analysis, id: "quant3d", input: "folder", params: [from, ...analysis.params] } as Analysis;
    const grouped = makePlan({ jobId: "j3", analysis: sheet, title: "", draft: d, settings: { condition_from: "parent" }, channels: [], grouped: true });
    expect(grouped.settings).toEqual([{ label: "Conditions", value: "Gelatin (1)" }, { label: "Brighter by", value: "Automatic" }]);
    expect(makePlan({ jobId: "j4", analysis: sheet, title: "", draft: d, settings: { condition_from: "parent" }, channels: [] }).settings[0]).toEqual({ label: "Condition comes from", value: "Folder the file is in" });
  });
});

describe("how long a run will take", () => {
  it("is judged from the seconds per stack of the last runs here", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
    expect(estimateText("domains", 15, storage)).toBeNull();
    expect(runTime("domains", 15, storage)).toBe("Ready to run.");
    store.set("fluorostats.durations", JSON.stringify({ "run-stack:domains": [12] }));
    expect(estimateText("domains", 15, storage)).toBe("about 3 minutes");
    expect(estimateText("domains", 2, storage)).toBe("under a minute");
    expect(estimateText("domains", 5, storage)).toBe("about 1 minute");
    expect(estimateText("domains", 500, storage)).toBe("about 1.7 hours");
    expect(estimateText("domains", 0, storage)).toBeNull();
    expect(runTime("domains", 15, storage)).toBe("About 3 minutes on this computer.");
    expect(runTime(null, 15, storage)).toBe("Ready to run.");
    expect(() => rememberRun("depth", 30, 0)).not.toThrow();
  });

  it("is never said while stacks are still being read: the count read so far is", () => {
    expect(checkingText({ done: 40, total: 158 })).toBe("Checking the stacks… 40 of 158 read");
    expect(checkingText({ done: 158, total: 158 })).toBe("Checking the experiment…");
    expect(checkingText({ done: 0, total: 0 })).toBe("Checking the experiment…");
  });
});
