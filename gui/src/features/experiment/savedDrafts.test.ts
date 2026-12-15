import { describe, expect, it } from "vitest";
import { MAX_SAVED_DRAFTS, draftSummary, draftToOffer, parseDrafts, restorable, withDraft } from "./savedDrafts";
import type { Draft } from "./draft";

const draft = (folder: string, stacks = 2): Draft => ({
  folder,
  control: "kept-1",
  conditions: [{ id: "kept-1", name: "4 h", color: 0, blanks: [], stacks: Array.from({ length: stacks }, (_, i) => ({ id: `s${i}`, path: `${folder}/4h_${i}.tif`, label: null, role: "primary" as const, suggestion: null })) }],
});

describe("experiments saved per dataset", () => {
  it("saves a draft under its dataset, newest first, and drops one emptied of stacks", () => {
    let saved = withDraft({}, { draft: draft("/d/time course") }, 1);
    saved = withDraft(saved, { draft: draft("/d/cells") }, 2);
    expect(Object.keys(saved)).toEqual(["/d/cells", "/d/time course"]);
    saved = withDraft(saved, { draft: draft("/d/time course", 0) }, 3);
    expect(Object.keys(saved)).toEqual(["/d/cells"]);
    expect(withDraft(saved, { draft: { conditions: [], folder: null, control: null } }, 4)).toBe(saved);
  });

  it("counts a saved draft's stacks as the Experiment does: a label image beside a stack is no stack (r33 real-data N4)", () => {
    // the shape a filled dataset of 8 volumes and their 8 label images saves: both kinds in `stacks`, the label ones marked
    const d = draft("/d/labelled", 8);
    const labels = d.conditions.flatMap((c) => c.stacks).map((st, i) => ({ ...st, id: `l${i}`, path: `${st.path}.labels.tif`, labels: true }));
    const holding = (extra: typeof labels, keep = true): Draft => ({ ...d, conditions: d.conditions.map((c) => ({ ...c, stacks: [...(keep ? c.stacks : []), ...extra] })) });
    expect(draftSummary(holding(labels))).toBe("1 condition, 8 stacks");
    expect(Object.keys(withDraft({}, { draft: holding(labels) }, 1))).toEqual(["/d/labelled"]);
    // a draft holding label images alone has nothing to continue
    expect(withDraft({}, { draft: holding(labels, false) }, 1)).toEqual({});
  });

  it("keeps the newest few datasets only", () => {
    let saved = {};
    for (let i = 0; i < MAX_SAVED_DRAFTS + 3; i++) saved = withDraft(saved, { draft: draft(`/d/set ${i}`) }, i);
    expect(Object.keys(saved)).toHaveLength(MAX_SAVED_DRAFTS);
    expect(Object.keys(saved)[0]).toBe(`/d/set ${MAX_SAVED_DRAFTS + 2}`);
  });

  it("offers the dataset at hand's draft only, else (no dataset at hand) the newest, with what it holds", () => {
    const saved = withDraft(withDraft({}, { draft: draft("/d/a") }, 1), { draft: draft("/d/b", 3) }, 2);
    expect(draftToOffer(saved, "/d/a")?.folder).toBe("/d/a");
    expect(draftToOffer(saved, "/d/a/4 h")?.folder).toBe("/d/a");
    // another dataset's draft is never offered for the one at hand
    expect(draftToOffer(saved, "/elsewhere")).toBeNull();
    expect(draftToOffer(saved, null)?.folder).toBe("/d/b");
    // nor one that spans a library location
    const library = withDraft(saved, { draft: draft("/Users/me/Downloads") }, 3);
    expect(draftToOffer(library, null, (f) => f === "/Users/me/Downloads")?.folder).toBe("/d/b");
    expect(draftToOffer(library, "/Users/me/Downloads/a", (f) => f === "/Users/me/Downloads")).toBeNull();
    expect(draftToOffer({}, "/d/a")).toBeNull();
    expect(draftSummary(draft("/d/b", 3))).toBe("1 condition, 3 stacks");
    expect(draftSummary(draft("/d/b", 3), "image")).toBe("1 condition, 3 images"); // a 2D analysis's draft (r15 quant walk N-L4)
  });

  it("reads back what it wrote, ignores anything else, and restores with fresh ids", () => {
    const saved = withDraft({}, { draft: draft("/d/a") }, 5);
    expect(parseDrafts(JSON.stringify(saved))).toEqual(saved);
    expect(parseDrafts("not json")).toEqual({});
    expect(parseDrafts(JSON.stringify({ x: { savedAt: "no" }, y: [] }))).toEqual({});
    expect(parseDrafts(null)).toEqual({});
    const back = restorable(saved["/d/a"]!);
    expect(back.draft.conditions[0]!.stacks.map((s) => s.path)).toEqual(["/d/a/4h_0.tif", "/d/a/4h_1.tif"]);
    expect(back.draft.conditions[0]!.id).not.toBe("kept-1");
    expect(back.draft.control).toBe(back.draft.conditions[0]!.id);
  });
});
