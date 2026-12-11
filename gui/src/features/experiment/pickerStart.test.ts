import { describe, expect, it } from "vitest";
import { makeStack } from "./model";
import { pickerStart } from "./useExperiment";
import type { ExperimentSetup } from "./useExperimentSetup";

const setup = (over: { folder?: string | null; stacks?: string[]; tunedOn?: string | null; switchPending?: boolean }) =>
  ({
    draft: { folder: over.folder ?? null, control: null, conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: (over.stacks ?? []).map((p) => makeStack(p)) }] },
    tunedOn: over.tunedOn ?? null,
    switchPending: over.switchPending ?? false,
  }) as unknown as ExperimentSetup;

describe("where Experiment's pickers start", () => {
  it("never at an emptied experiment's old folder: at the dataset open, or the stack tuned in Explore", () => {
    expect(pickerStart(setup({ folder: "/data/Old set" }), "/data/New set", "/data")).toBe("/data/New set");
    expect(pickerStart(setup({ folder: "/data/Old set", tunedOn: "/data/Tuned set/x/a.tif" }), null, "/data")).toBe("/data/Tuned set/x");
    expect(pickerStart(setup({ folder: "/data/Old set" }), null, "/data")).toBe("/data");
  });

  it("at the experiment's own folder while it holds stacks, unless it is of another dataset than the one open", () => {
    expect(pickerStart(setup({ folder: "/data/Set A", stacks: ["/data/Set A/a1.tif"] }), "/data/Set B", "/data")).toBe("/data/Set A");
    expect(pickerStart(setup({ folder: "/data/Set A", stacks: ["/data/Set A/a1.tif"], switchPending: true }), "/data/Set B", "/data")).toBe("/data/Set B");
  });
});
