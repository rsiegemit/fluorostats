import { describe, expect, it } from "vitest";
import { newId } from "@/features/experiment/model";
import { freshIds, readSession, recallExperiment, rememberExperiment, SESSION_KEY, writeSession } from "./session";
import type { Draft } from "@/features/experiment/draft";

const memory = () => {
  const values = new Map<string, string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v) };
};

const draft: Draft = {
  folder: "/d",
  control: "c1",
  conditions: [
    { id: "c1", name: "Glass", color: 0, blanks: [], stacks: [{ id: "s1", path: "/d/a.oib", label: null, role: "primary", suggestion: null }] },
    { id: "c2", name: "Agar", color: 1, blanks: [], stacks: [] },
  ],
};

describe("the session", () => {
  it("merges what is written into what was kept, and reads nothing from bad values", () => {
    const store = memory();
    expect(readSession(store)).toEqual({});
    writeSession(store, { stackPath: "/d/a.oib" });
    writeSession(store, { route: "/results" });
    expect(readSession(store)).toEqual({ stackPath: "/d/a.oib", route: "/results" });
    store.setItem(SESSION_KEY, "[1]");
    expect(readSession(store)).toEqual({});
    store.setItem(SESSION_KEY, "{bad");
    expect(readSession(store)).toEqual({});
    expect(readSession(undefined)).toEqual({});
    writeSession(undefined, { route: "/" }); // no storage: nothing to keep
  });

  it("gives a restored experiment fresh ids, keeping which condition is the control", () => {
    const fresh = freshIds(draft);
    const [a, b] = fresh.conditions;
    // ids made after a restore never repeat a restored one
    expect(new Set([a!.id, b!.id, a!.stacks[0]!.id, newId("c"), newId("s")]).size).toBe(5);
    expect(fresh.control).toBe(a!.id);
    expect(a!.stacks[0]!.path).toBe("/d/a.oib");
    expect(freshIds({ ...draft, control: null }).control).toBeNull();
  });

  it("keeps each left-out stack pointing at its condition under the new ids", () => {
    const out = { ...draft, leftOutStacks: [{ stack: draft.conditions[0]!.stacks[0]!, from: "c2" }, { stack: draft.conditions[0]!.stacks[0]!, from: null }] };
    const fresh = freshIds(out);
    expect(fresh.leftOutStacks!.map((x) => x.from)).toEqual([fresh.conditions[1]!.id, null]);
  });

  it("gives each left-out stack a fresh id too, so one put back never shares an id with a stack in a condition", () => {
    const out = { ...draft, leftOutStacks: [{ stack: draft.conditions[0]!.stacks[0]!, from: "c2" }] };
    const fresh = freshIds(out);
    const kept = new Set(fresh.conditions.flatMap((c) => c.stacks.map((st) => st.id)));
    const id = fresh.leftOutStacks![0]!.stack.id;
    expect(id).not.toBe(draft.conditions[0]!.stacks[0]!.id);
    expect(kept.has(id)).toBe(false);
    expect(fresh.leftOutStacks![0]!.stack.path).toBe(draft.conditions[0]!.stacks[0]!.path);
  });

  it("keeps the experiment being set up across launches", () => {
    const store = memory();
    expect(recallExperiment(store)).toBeNull();
    rememberExperiment({ draft, started: true }, store);
    const back = recallExperiment<{ draft: Draft; started: boolean }>(store)!;
    expect(back.started).toBe(true);
    expect(back.draft.conditions.map((c) => c.name)).toEqual(["Glass", "Agar"]);
    store.setItem(SESSION_KEY, JSON.stringify({ experiment: { draft: { conditions: "no" } } }));
    expect(recallExperiment(store)).toBeNull();
    // a browser tab keeps nothing across launches
    expect(recallExperiment()).toBeNull();
    rememberExperiment({ draft });
  });
});
