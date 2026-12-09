import { describe, expect, it } from "vitest";
import { estimate, fmtRemaining, projectRemaining, recall, remember } from "./eta";

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

describe("projectRemaining", () => {
  it("projects the rate so far onto the items left", () => {
    expect(projectRemaining(3, 15, 60)).toBe(240); // 20 s a stack, 12 to go
  });
  it("never guesses from one item: its time carries the start-up, and items side by side finish together", () => {
    expect(projectRemaining(1, 15, 17)).toBeNull();
    // from the second, the pace since the first: 4 s a stack, 13 to go
    expect(projectRemaining(2, 15, 21, { firstAt: 17, remembered: null })).toBe(52);
  });
  it("takes this computer's remembered pace until the run has its own", () => {
    expect(projectRemaining(0, 15, 10, { firstAt: null, remembered: 5 })).toBe(65);
    expect(projectRemaining(1, 15, 17, { firstAt: 17, remembered: 5 })).toBe(70);
    expect(projectRemaining(3, 15, 25, { firstAt: 17, remembered: 5 })).toBe(48); // own: 4 s a stack
  });
  it("says nothing before the first item, once all are done, or without a total", () => {
    expect(projectRemaining(0, 15, 30)).toBeNull();
    expect(projectRemaining(15, 15, 300)).toBeNull();
    expect(projectRemaining(3, null, 60)).toBeNull();
  });
});

describe("estimate", () => {
  it("fills against the expected time but never shows done early", () => {
    expect(estimate(3, 6)).toEqual({ fraction: 0.5, remaining: 3 });
    expect(estimate(9, 6)).toEqual({ fraction: 0.95, remaining: null });
  });
  it("is indeterminate without an expectation", () => {
    expect(estimate(3, null)).toEqual({ fraction: null, remaining: null });
  });
});

describe("fmtRemaining", () => {
  it("rounds to what a person can use", () => {
    expect(fmtRemaining(2)).toBe("a few seconds left");
    expect(fmtRemaining(23)).toBe("about 25 s left");
    expect(fmtRemaining(250)).toBe("about 4 min left");
    expect(fmtRemaining(3 * 3600 + 5 * 60)).toBe("about 3 h 05 min left");
  });
});

describe("remember / recall", () => {
  it("recalls the median of the last five and survives bad storage", () => {
    const st = memoryStorage();
    expect(recall("preview:domains", st)).toBeNull();
    for (const v of [9, 8, 30, 8.5, 9.5, 100]) remember("preview:domains", v, st);
    expect(recall("preview:domains", st)).toBe(9.5); // 100, 9.5, 8.5, 30, 8 → median 9.5
    remember("x", Number.NaN, st);
    expect(recall("x", st)).toBeNull();
    st.setItem("fluorostats.durations", "{not json");
    expect(recall("preview:domains", st)).toBeNull();
    expect(recall("y", undefined)).toBeNull();
  });
});
