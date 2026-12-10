import { describe, expect, it } from "vitest";
import type { Analysis, AnalysisId } from "@/api/types";
import { emptyDraft } from "./model";
import { describeRun, type RunState } from "./runReadiness";

const analysis = (id: AnalysisId, title: string) => ({ id, title }) as Analysis;

/** A folder analysis on a folder of two stacks, ready to run. */
const folderRun = (over: Partial<RunState> = {}): RunState => ({
  analysis: analysis("quant2d", "2D coverage"),
  manifestKind: null,
  blanksUsed: false,
  draft: emptyDraft(),
  validation: { state: "idle", problems: [] },
  mapped: [],
  folderInputs: { labelFiles: [], stacks: 2, conditions: 1, pending: false, first: "/data/A/a1.tif", names: ["A"], paths: ["/data/A/a1.tif", "/data/A/a2.tif"], mixed: [] },
  effectiveInput: "/data",
  settingProblems: [],
  firstPlanes: null,
  ...over,
});

describe("describeRun", () => {
  it("runs a folder analysis with nothing to say", () => {
    const run = describeRun(folderRun({ firstPlanes: 1 }));
    expect(run.blocked).toBeNull();
    expect(run.warning).toBeNull();
  });

  it("warns before 2D coverage reads a folder of z-stacks, naming the stack and its planes", () => {
    const run = describeRun(folderRun({ firstPlanes: 12 }));
    expect(run.warning).toBe("a1.tif is a z-stack of 12 slices, and 2D coverage reads single-slice images: choose 3D network and coverage for z-stacks.");
    expect(run.blocked).toBeNull();
    expect(describeRun(folderRun({ analysis: analysis("quant3d", "3D network and coverage"), firstPlanes: 12 })).warning).toBeNull();
  });

  it("waits until the folder's files are listed: what it would ask about (files named like blanks) is known only then", () => {
    const counting = folderRun({ folderInputs: { labelFiles: [], stacks: 0, conditions: 0, pending: true, first: null, names: [], paths: [], mixed: [] } });
    expect(describeRun(counting).blocked).toBe("Counting stacks…");
  });

  it("will not start with a typed setting the command would refuse", () => {
    const problem = "Stacks at once: type auto, or a whole number of 1 or more.";
    expect(describeRun(folderRun({ settingProblems: [problem] })).blocked).toBe(problem);
    const manifest = folderRun({ analysis: analysis("depth", "Dye penetration with depth"), manifestKind: "depth", settingProblems: [problem] });
    expect(describeRun(manifest).blocked).toBe("Add a condition with stacks first.");
  });

  it("never starts a run that would stop at a file it cannot read, though the experiment checks out", () => {
    const draft = { folder: "/d", control: null, conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: [{ id: "s", path: "/d/A/a.tif", label: null, role: "primary" as const, suggestion: null }] }] };
    const bad = { text: "a.tif cannot be read: x.", conditionId: "c", conditionIds: ["c"], stackIds: ["s2", "s3"], blank: false, unreadable: true };
    const base = { analysis: analysis("depth", "Dye penetration with depth"), manifestKind: "depth" as const, draft, validation: { state: "ok" as const, problems: [] as [] } };
    expect(describeRun(folderRun({ ...base, mapped: [bad] })).blocked).toBe("2 files cannot be read. Leave them out to run the rest.");
    expect(describeRun(folderRun({ ...base, mapped: [{ ...bad, stackIds: ["s2"] }] })).blocked).toBe("A file cannot be read. Leave it out to run the rest.");
    expect(describeRun(folderRun({ ...base, mapped: [] })).blocked).toBeNull();
  });
});
