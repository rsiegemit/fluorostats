import { describe, expect, it } from "vitest";
import type { Analysis, AnalysisId } from "@/api/types";
import { CONTROL_SERIES } from "@/lib/color";
import { CATALOG } from "@/test/catalog";
import { folderGroups, isGroupedAnalysis, isManifestAnalysis } from "./manifest";
import { conditionSummary, draftByImage, emptyDraft, inRunOrder, makeStack } from "./model";
import { describeRun, type RunState } from "./runReadiness";
import { groupedJob } from "./useSubmitRun";
import type { Condition, Draft } from "./draft";

// a paper palette by slot (the control's grey at its slot), as figureSeriesHex reads tokens.css
const PAPER = Array.from({ length: 13 }, (_, i) => `#0000${i.toString(16).padStart(2, "0")}`);

const condition = (id: string, name: string, color: number, paths: string[], aux: string[] = []): Condition => ({
  id,
  name,
  color,
  blanks: [],
  stacks: [...paths.map((p) => makeStack(p)), ...aux.map((p) => ({ ...makeStack(p), role: "aux" as const }))],
});

/** Day 1 (the control) and Day 5 from a flat folder, one Day 5 stack marked extra. */
const draft = (): Draft => ({
  folder: "/data/Live Dead",
  control: "c1",
  conditions: [
    condition("c1", "Day 1", CONTROL_SERIES, ["/data/Live Dead/d1 (1).oib", "/data/Live Dead/d1 (2).oib"]),
    condition("c2", " Day 5 ", 0, ["/data/Live Dead/d5 (2).oib", "/data/Live Dead/d5 (3).oib"], ["/data/Live Dead/d5 (4).oib"]),
  ],
  leftOut: ["/data/Live Dead/d5 (1).oib"],
});

describe("a folder analysis on the experiment's conditions", () => {
  it("is offered for the catalog's folder analyses only, never by their ids", () => {
    const byId = (id: AnalysisId) => CATALOG.find((a) => a.id === id);
    expect((["quant3d", "quant2d", "viability", "depth", "domains"] as AnalysisId[]).map((id) => isGroupedAnalysis(byId(id)))).toEqual([true, true, false, false, false]);
    // a new analysis is a manifest or a folder analysis by what the catalog says of it
    const served = { ...byId("quant3d")!, input: "manifest" } as Analysis;
    expect([isGroupedAnalysis(served), isManifestAnalysis(served), isGroupedAnalysis(undefined)]).toEqual([false, true, false]);
  });

  it("runs each condition's samples in run order, in its paper colour, the control marked; extra fields go as extra fields (recorded, not measured), blanks chosen at Run not at all", () => {
    expect(folderGroups(draft(), PAPER, ["/data/Live Dead/d5 (3).oib"])).toEqual([
      {
        name: "Day 1",
        color: PAPER[CONTROL_SERIES],
        control: true,
        stacks: [
          { label: "d1 (1)", path: "/data/Live Dead/d1 (1).oib" },
          { label: "d1 (2)", path: "/data/Live Dead/d1 (2).oib" },
        ],
      },
      {
        name: "Day 5",
        color: PAPER[0],
        stacks: [
          { label: "d5 (2)", path: "/data/Live Dead/d5 (2).oib" },
          { label: "d5 (4)", path: "/data/Live Dead/d5 (4).oib", role: "aux" },
        ],
      },
    ]);
    // a condition of extra fields alone has no sample: not a group
    const extrasOnly = { ...draft(), conditions: [...draft().conditions, condition("c4", "Day 7", 2, [], ["/data/Live Dead/d7.oib"])] };
    expect(folderGroups(extrasOnly, PAPER).map((g) => g.name)).toEqual(["Day 1", "Day 5"]);
    // a condition left with no sample is not a group
    const empty = { ...draft(), conditions: [...draft().conditions, condition("c3", "Day 9", 1, [])] };
    expect(folderGroups(empty, PAPER).map((g) => g.name)).toEqual(["Day 1", "Day 5"]);
  });

  it("submits the folder holding every stack, the groups, the run's notes and percentages in its plots", () => {
    const job = groupedJob("quant3d", "Live Dead — 3D", draft(), { count_objects: true }, [], "/out/run", PAPER);
    expect(job).toMatchObject({
      kind: "quant3d",
      label: "Live Dead — 3D",
      input_dir: "/data/Live Dead",
      params: { count_objects: true, plot_percent: true },
      output_dir: "/out/run",
      left_out: ["/data/Live Dead/d5 (1).oib"],
      flagged: [],
    });
    expect(job.groups?.map((g) => [g.name, g.stacks.length])).toEqual([
      ["Day 1", 2],
      ["Day 5", 3],
    ]);
    // files chosen as blanks at Run: out of the groups, and left out as blanks so the run records them so
    const blanks = groupedJob("quant3d", "x", draft(), {}, ["/data/Live Dead/d1 (1).oib"], null, PAPER);
    expect(blanks.params?.leave_out).toEqual(["/data/Live Dead/d1 (1).oib"]);
    expect(blanks.groups?.[0]?.stacks.map((s) => s.path)).toEqual(["/data/Live Dead/d1 (2).oib"]);
    // a whole condition chosen as blanks: the folder still holds its files, which --leave-out names
    const sub: Draft = { ...emptyDraft(), conditions: [condition("a", "Control", 0, ["/d/Control/c1.tif"]), condition("b", "Treated", 1, ["/d/Treated/t1.tif"])] };
    const job2 = groupedJob("quant3d", "x", sub, {}, ["/d/Control/c1.tif"], null, PAPER);
    expect([job2.input_dir, job2.groups?.map((g) => g.name)]).toEqual(["/d", ["Treated"]]);
  });

  it("colours the conditions by run order, the control keeping its own", () => {
    const d = draft();
    const shuffled = { ...d, conditions: [condition("c0", "Day 0", 5, []), ...d.conditions] };
    expect(inRunOrder(shuffled).conditions.map((c) => c.color)).toEqual([0, CONTROL_SERIES, 1]);
    // nothing to change: the same draft
    expect(inRunOrder(d)).toBe(d);
  });
});

const state = (over: Partial<RunState>): RunState => ({
  analysis: { id: "quant3d", title: "3D network and coverage" } as Analysis,
  sheetKind: "quant3d",
  draft: draft(),
  validation: { state: "idle", problems: [] },
  mapped: [],
  settingProblems: [],
  firstPlanes: null,
  ...over,
});

describe("describeRun on the experiment's conditions", () => {
  it("counts the samples only, and says the extra fields are left out of this run", () => {
    const run = describeRun(state({}));
    expect(run.blocked).toBeNull();
    expect([run.runCount, run.ignoredExtras, run.runLabel]).toEqual([4, 1, "Run the experiment"]);
  });

  // r16 app F3: a file of several images is a sample per image in a folder analysis, said before the run as the run counts them
  it("counts each image of a multi-image file as a sample, so one such file per condition can be tested", () => {
    const files: Draft = { ...emptyDraft(), conditions: [condition("c1", "Ctrl", 0, ["/d/ctrl.ome.tif"]), condition("c2", "Drug", 1, ["/d/drug.ome.tif"])] };
    expect(describeRun(state({ draft: files })).designNote).toBe("No condition has two samples, so nothing can be tested: the run reports values only.");
    const images = new Map([["/d/ctrl.ome.tif", 3], ["/d/drug.ome.tif", 3]]);
    const counted = draftByImage(files, images);
    expect(describeRun(state({ draft: counted })).designNote).toBeNull();
    expect(describeRun(state({ draft: counted })).runCount).toBe(6);
    expect(conditionSummary(counted.conditions[0]!, true, { blanks: false, extras: false, noun: "image" })).toBe("The control, 3 images");
    // a file of one image, or no count read, stays one
    expect(draftByImage(files, new Map([["/d/other.tif", 1]]))).toBe(files);
  });

  it("will not run when every stack is marked extra", () => {
    const allExtra: Draft = { ...emptyDraft(), conditions: [condition("c1", "Day 1", 0, [], ["/d/a.oib"])] };
    expect(describeRun(state({ draft: allExtra })).blocked).toBe("Every stack is marked extra: mark at least one as a sample to run.");
  });

  it("will not run conditions it cannot tell apart: one without a name, or two of one name in any script", () => {
    const named = (a: string, b: string): Draft => ({ ...emptyDraft(), conditions: [condition("c1", a, 0, ["/d/a.oib"]), condition("c2", b, 1, ["/d/b.oib"])] });
    expect(describeRun(state({ draft: named("日 1", " 日 1 ") })).blocked).toBe("Two conditions share a name: rename one to run.");
    expect(describeRun(state({ draft: named("יום 1", "  ") })).blocked).toBe("Name every condition to run.");
    expect(describeRun(state({ draft: named("יום 1", "יום 5") })).blocked).toBeNull();
  });

  it("warns before 2D coverage reads an experiment's z-stack, naming its first stack", () => {
    const run = describeRun(state({ analysis: { id: "quant2d", title: "2D coverage", planes: "2d" } as Analysis, sheetKind: "quant2d", firstStack: "/data/Live Dead/d1 (1).oib", firstPlanes: 13 }));
    expect(run.warning).toMatch(/^d1 \(1\)\.oib is a z-stack of 13 slices/);
  });
});
