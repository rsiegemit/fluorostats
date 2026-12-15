import { describe, expect, it } from "vitest";
import type { Analysis, AnalysisId } from "@/api/types";
import { describeRun, type RunState, windowInReference } from "./runReadiness";
import { unreadableProblems } from "./unreadable";
import type { Draft } from "./draft";

const analysis = (id: AnalysisId, title: string) => ({ id, title, planes: id === "quant2d" ? "2d" : "3d" }) as Analysis;
const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
const draft: Draft = { folder: "/data", control: null, conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: [stack("s1", "/data/A/a1.tif"), stack("s2", "/data/A/a2.tif")] }] };

/** 2D coverage on an experiment of two stacks, ready to run. */
const experimentRun = (over: Partial<RunState> = {}): RunState => ({
  analysis: analysis("quant2d", "2D coverage"),
  sheetKind: "quant2d",
  draft,
  validation: { state: "idle", problems: [] },
  mapped: [],
  settingProblems: [],
  firstStack: "/data/A/a1.tif",
  firstPlanes: null,
  ...over,
});

describe("describeRun", () => {
  it("runs with nothing to say, or waits for the analyses", () => {
    const run = describeRun(experimentRun({ firstPlanes: 1 }));
    expect(run.blocked).toBeNull();
    expect(run.warning).toBeNull();
    expect([run.runCount, run.runLabel]).toEqual([2, "Run the experiment"]);
    expect(describeRun(experimentRun({ analysis: undefined, sheetKind: null })).blocked).toBe("Loading the analyses…");
  });

  it("warns before 2D coverage reads z-stacks, naming the stack and its planes", () => {
    const run = describeRun(experimentRun({ firstPlanes: 12 }));
    expect(run.warning).toBe("a1.tif is a z-stack of 12 slices, and 2D coverage reads single-slice images: choose 3D network and coverage for z-stacks.");
    expect(run.blocked).toBeNull();
    expect(describeRun(experimentRun({ analysis: analysis("quant3d", "3D network and coverage"), sheetKind: "quant3d", firstPlanes: 12 })).warning).toBeNull();
  });

  it("will not start with a typed setting the command would refuse", () => {
    const problem = "Stacks at once: type auto, or a whole number of 1 or more.";
    expect(describeRun(experimentRun({ settingProblems: [problem] })).blocked).toBe(problem);
    const empty = experimentRun({ analysis: analysis("depth", "Dye penetration with depth"), sheetKind: "depth", draft: { ...draft, conditions: [] }, settingProblems: [problem] });
    expect(describeRun(empty).blocked).toBe("Add a condition with stacks first.");
  });

  it("says why depth cannot run when every stack holds one value, never to add stacks (r13 ood L9)", () => {
    const two: Draft = { ...draft, conditions: [draft.conditions[0]!, { id: "d", name: "B", color: 1, blanks: [], stacks: [stack("s3", "/data/B/b1.tif")] }] };
    const flat = "every voxel holds 1000, so there is no signal to measure";
    const reasons = new Map(["/data/A/a1.tif", "/data/A/a2.tif", "/data/B/b1.tif"].map((p) => [p, flat]));
    const mapped = unreadableProblems(two, reasons, new Set(), "Dye penetration with depth");
    const none = { ...two, conditions: two.conditions.map((c) => ({ ...c, stacks: [] })) };
    const blocked = describeRun(experimentRun({ analysis: analysis("depth", "Dye penetration with depth"), sheetKind: "depth", draft: none, mapped })).blocked;
    expect(blocked).toContain("Nothing in A can be measured by Dye penetration with depth: ");
    expect(blocked).toContain("no signal to measure");
    expect(blocked).toMatch(/ Nothing in B can be measured either\.$/);
    expect(blocked).not.toContain("Add stacks");
    const one = describeRun(experimentRun({ analysis: analysis("depth", "Dye penetration with depth"), sheetKind: "depth", draft: none, mapped: mapped.slice(0, 1) })).blocked;
    expect(one).toBe(mapped[0]!.text);
  });

  it("never runs conditions with no stack, and names those a run would drop", () => {
    const none = (id: string, name: string) => ({ id, name, color: 1, blanks: [], stacks: [] });
    const allEmpty = { ...draft, conditions: [none("c1", "A"), none("c2", "B")] };
    expect(describeRun(experimentRun({ analysis: analysis("depth", "Dye penetration with depth"), sheetKind: "depth", draft: allEmpty })).blocked).toBe("Add stacks to a condition first.");
    const some = describeRun(experimentRun({ draft: { ...draft, conditions: [...draft.conditions, none("c2", "B"), none("c3", "C")] } }));
    expect(some.blocked).toBeNull();
    expect(some.emptyConditions).toEqual([
      { id: "c2", name: "B" },
      { id: "c3", name: "C" },
    ]);
    expect(describeRun(experimentRun({})).emptyConditions).toEqual([]);
  });

  it("says before the run which conditions cannot be tested for want of a second sample", () => {
    const cond = (id: string, name: string, n: number) => ({ id, name, color: 0, blanks: [], stacks: Array.from({ length: n }, (_, i) => stack(`${id}${i}`, `/data/${name}/${i}.tif`)) });
    const of = (...cs: ReturnType<typeof cond>[]) => describeRun(experimentRun({ draft: { ...draft, conditions: cs } })).designNote;
    expect(of(cond("a", "A", 1), cond("b", "B", 1))).toBe("No condition has two samples, so nothing can be tested: the run reports values only.");
    expect(of(cond("a", "Common", 4), cond("b", "Rare", 1))).toBe("Rare has one sample, so it will not be tested.");
    expect(of(cond("a", "A", 3), cond("b", "B", 1), cond("c", "C", 1))).toBe("B and C have one sample each, so they will not be tested.");
    expect(of(cond("a", "A", 2), cond("b", "B", 2))).toBeNull();
    expect(of(cond("a", "A", 1))).toBe("One condition: each measure is summarised, nothing is compared.");
    expect(of(cond("a", "A", 5), cond("b", "Empty", 0))).toBe("One condition: each measure is summarised, nothing is compared.");
    expect(of()).toBeNull();
  });

  it("never starts a run that would stop at a file it cannot read, though the experiment checks out", () => {
    const bad = { text: "a.tif cannot be read: x.", conditionId: "c", conditionIds: ["c"], stackIds: ["s2", "s3"], blank: false, unreadable: true };
    const base = { analysis: analysis("depth", "Dye penetration with depth"), sheetKind: "depth" as const, validation: { state: "ok" as const, problems: [] as [] } };
    expect(describeRun(experimentRun({ ...base, mapped: [bad] })).blocked).toBe("2 files cannot be read. Leave them out to run the rest.");
    expect(describeRun(experimentRun({ ...base, mapped: [{ ...bad, stackIds: ["s2"] }] })).blocked).toBe("A file cannot be read. Leave it out to run the rest.");
    expect(describeRun(experimentRun({ ...base, mapped: [] })).blocked).toBeNull();
  });

  it("says in the footer when a blank or a whole condition is the way on, not leaving files out", () => {
    const base = { analysis: analysis("depth", "Dye penetration with depth"), sheetKind: "depth" as const, validation: { state: "ok" as const, problems: [] as [] } };
    const p = { text: "x", conditionId: draft.conditions[0]!.id, conditionIds: [draft.conditions[0]!.id], stackIds: ["s2"], blank: false, unreadable: true };
    const name = draft.conditions[0]!.name;
    expect(describeRun(experimentRun({ ...base, mapped: [{ ...p, blankless: true }] })).blocked).toBe(`The blank of ${name} leaves no signal to normalise to: remove it to run.`);
    expect(describeRun(experimentRun({ ...base, mapped: [{ ...p, whole: true }] })).blocked).toBe(`Nothing in ${name} can be measured: leave it out to run the rest.`);
    // a whole condition beside files of another: each said, never the files' answer under the condition's sentence (r15 ood N9)
    const other = { ...p, conditionId: "elsewhere", conditionIds: ["elsewhere"], stackIds: ["s7", "s8"] };
    expect(describeRun(experimentRun({ ...base, mapped: [{ ...p, whole: true }, other] })).blocked).toBe(`Nothing in ${name} can be measured: leave it out to run the rest. 2 files cannot be read. Leave them out to run the rest.`);
  });

  it("holds a folder analysis back, naming the file, until a file it cannot read is left out", () => {
    const reasons = new Map([["/data/A/a2.tif", "ValueError: the plane files do not match the image (Z: 0 planes, mainfile 13), so it is not read."]]);
    const mapped = unreadableProblems(draft, reasons);
    expect(mapped[0]!.text).toBe("a2.tif cannot be read: the plane files do not match the image (Z: 0 planes, mainfile 13), so it is not read. Leave it out to run the rest.");
    expect(mapped[0]!.stackIds).toEqual(["s2"]);
    expect(describeRun(experimentRun({ mapped })).blocked).toBe("A file cannot be read. Leave it out to run the rest.");
  });
});

describe("a depth range inside the slices each profile is normalised to", () => {
  // each stack's depth of its last reference slice, as the engine serves it (`api.fit`'s `reference_um`)
  it("is refused before the run, with the depth to end past", () => {
    expect(windowInReference([[0, 2], "full"], [2, 2])).toBe(
      "The depth range 0–2 µm ends inside the first slices each profile is normalised to (down to 2 µm in every stack), so it would read the same for every sample: end it deeper than 2 µm.",
    );
    expect(windowInReference([[0, 60]], [2, 2])).toBeNull();
    expect(windowInReference(["full"], [2])).toBeNull();
  });

  it("counts the stacks it is inside for, and knows nothing without a stack's depth", () => {
    expect(windowInReference([[0, 1.5]], [2, 1])).toMatch(/down to 2 µm in 1 of 2 stacks/);
    // the run's own surface slices: ten of 5 µm reach 45 µm
    expect(windowInReference([[0, 30], [0, 60]], [45])).toMatch(/^The depth range 0–30 µm ends inside .*down to 45 µm in every stack/);
    expect(windowInReference([[0, 1]], [0])).toBeNull();
    expect(windowInReference([[0, 1]], [])).toBeNull();
  });
});

// Regression (r33 synthetic N46): a folder analysis stayed "Ready to run" after its data folder moved, and only Run refused
describe("a folder analysis whose data folder cannot be found", () => {
  const gone = "data cannot be found: it may have been moved or renamed. Open the dataset again to run.";
  it("holds Run and says why", () => expect(describeRun(experimentRun({ folderProblem: gone })).blocked).toBe(gone));
  it("is no hold for an analysis the server checks as a manifest, which says it as its own problems", () => {
    const manifest = { ...analysis("depth", "Dye penetration with depth"), input: "manifest" } as Analysis;
    expect(describeRun(experimentRun({ analysis: manifest, sheetKind: "depth", folderProblem: gone })).blocked).toBeNull();
  });
  it("does not hold a run whose folder is there", () => expect(describeRun(experimentRun({ folderProblem: null })).blocked).toBeNull());
});
