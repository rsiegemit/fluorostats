import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import type { Draft } from "./model";
import { SAVED_OBJECTS_NOTE, withSavedObjects } from "./savedObjects";

const stack = (path: string, labels = false) => ({ id: path, path, label: null, role: "primary" as const, suggestion: null, ...(labels ? { labels: true } : {}) });
const draft = (labels: boolean): Draft => ({ folder: "/d", control: null, conditions: [{ id: "a", name: "A", color: 0, blanks: [], stacks: [stack("/d/A/s1.tif"), stack("/d/A/s1_mask.tif", labels)] }] });
const params = [{ name: "save_labels" }] as Param[];

describe("an experiment holding label images", () => {
  it("saves the run's objects as label images, and says so", () => {
    const out = withSavedObjects({ save_labels: false }, draft(true), params, undefined);
    expect(out.settings.save_labels).toBe(true);
    expect(out.note).toBe(SAVED_OBJECTS_NOTE);
  });

  it("keeps saving them when the label images are left out of the measuring", () => {
    const d = draft(true);
    const [kept, mask] = d.conditions[0]!.stacks;
    const left: Draft = { ...d, conditions: [{ ...d.conditions[0]!, stacks: [kept!] }], leftOut: [mask!.path], leftOutStacks: [{ stack: mask!, from: "a", fromName: "A" }] };
    const out = withSavedObjects({ save_labels: false }, left, params, undefined);
    expect(out.settings.save_labels).toBe(true);
    expect(out.note).toBe(SAVED_OBJECTS_NOTE);
    expect(withSavedObjects({ save_labels: false }, { ...left, leftOutStacks: [{ stack: kept!, from: "a" }] }, params, undefined).note).toBeNull();
  });

  it("leaves the setting as the user set it, and an analysis that cannot save them alone", () => {
    const set = { save_labels: false };
    expect(withSavedObjects(set, draft(true), params, { save_labels: false })).toEqual({ settings: set, note: null });
    expect(withSavedObjects(set, draft(true), [], undefined)).toEqual({ settings: set, note: null });
    expect(withSavedObjects(set, draft(false), params, undefined)).toEqual({ settings: set, note: null });
    // already on by default: nothing to say
    expect(withSavedObjects({ save_labels: true }, draft(true), params, undefined).note).toBeNull();
  });
});
