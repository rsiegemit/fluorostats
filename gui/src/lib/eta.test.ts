import { describe, expect, it } from "vitest";
import { countdown, estimate, fmtRemaining, leftAt, projectRemaining, recall, remember } from "./eta";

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

/** A recorded run: 15 stacks of "Bright regions in a material" in 8 workers on this kind of computer,
    each stack's finish in seconds after the start (from its figures' times); the last stack
    finished at 32.4 s. Two sets: 8 finish together near 11 s, the other 7 from 22 s on. */
const RECORDED = [10.9, 11.2, 11.3, 11.5, 11.5, 11.7, 11.7, 11.8, 22.3, 22.7, 25.2, 31.0, 31.3, 32.0, 32.4];
const LAST = RECORDED[RECORDED.length - 1]!;

describe("projectRemaining", () => {
  it("projects the finished items over the time so far onto the items left", () => {
    expect(projectRemaining(3, 15, 60)).toBe(240); // 20 s a stack, 12 to go
  });
  it("counts a full set of workers' items as under way until a set has finished", () => {
    // 2 of 15 at 17 s with 8 workers: 13 × 17 / 8, not 13 × 1 s from two stacks finishing together
    expect(projectRemaining(2, 15, 17, { firstAt: null, remembered: null, workers: 8 })).toBeCloseTo(27.6, 1);
    // once more than a set is done, the plain rate
    expect(projectRemaining(9, 15, 22.3, { firstAt: null, remembered: null, workers: 8 })).toBeCloseTo((6 * 22.3) / 9, 5);
  });
  it("never projects less than the sets still to start take, each at least as long as the first item", () => {
    // 1 of 15 at 10.9 s: 14 left, two sets of 8 still to run
    expect(projectRemaining(1, 15, 10.9, { firstAt: 10.9, remembered: null, workers: 8 })).toBeCloseTo(21.8, 5);
    // no item starts once the last has (here after the 7th finished): the rate alone
    expect(projectRemaining(8, 15, 11.8, { firstAt: 10.9, remembered: null, workers: 8 })).toBeCloseTo((7 * 11.8) / 8, 5);
  });
  it("follows the recorded run to its last stack within about 10 s at every stack, and never says it is nearly done in the first set", () => {
    const pace = { firstAt: RECORDED[0]!, remembered: null, workers: 8 };
    RECORDED.slice(0, -1).forEach((at, i) => {
      const left = projectRemaining(i + 1, 15, at, pace)!;
      expect(Math.abs(left - (LAST - at))).toBeLessThan(10.5);
      if (i < 7) expect(left).toBeGreaterThan(10); // the first set: two sets are still to go
    });
  });
  it("is no less than an earlier whole run here says is left (its tables and figures included)", () => {
    expect(projectRemaining(0, 15, 10, { firstAt: null, remembered: 5, workers: null })).toBe(65);
    expect(projectRemaining(2, 15, 17, { firstAt: null, remembered: 3.8, workers: 8 })).toBeCloseTo(40, 5);
    // a run going slower than the remembered one: its own projection
    expect(projectRemaining(3, 15, 60, { firstAt: null, remembered: 1, workers: null })).toBe(240);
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
    // one threshold: below it a few seconds, from it the count in its steps
    expect([fmtRemaining(4.9), fmtRemaining(5)]).toEqual(["a few seconds left", "about 5 s left"]);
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

describe("the countdown between items (r10 walk-1 M7)", () => {
  it("never puts the time left back up while it still runs, and takes a new projection once it ran out", () => {
    // 1 of 4 done at 10 s: 30 s left
    const first = countdown(null, 1, 4, 10, 10);
    expect(first?.left).toBe(30);
    // 2 of 4 done at 40 s, slower than projected: never more than the 28 s the countdown still had
    const second = countdown(first, 2, 4, 40, 12);
    expect(second?.left).toBe(leftAt(first, 12));
    // the countdown ran out long ago: the new projection stands
    expect(countdown({ done: 1, at: 0, left: 5 }, 2, 4, 40, 100)?.left).toBe(40);
  });
});

describe("an honest countdown when one item is much slower (r13 walk-1 M-e)", () => {
  /** What a run shows each second, for items finishing at `finishes` (s), `workers` side by side. */
  function shown(finishes: number[], workers = 1): string[] {
    let anchor: ReturnType<typeof countdown> = null;
    const out: string[] = [];
    for (let now = 1; now < finishes[finishes.length - 1]!; now += 1) {
      const done = finishes.filter((t) => t <= now).length;
      anchor = countdown(anchor, done, finishes.length, now, now, { firstAt: done ? finishes[0]! : null, remembered: null, workers });
      const left = leftAt(anchor, now);
      out.push(left === null ? "" : fmtRemaining(left));
    }
    return out;
  }
  const seconds = (text: string) => (/about (\d+) s/.exec(text) ? Number(/about (\d+) s/.exec(text)![1]) : /about (\d+) min/.exec(text) ? 60 * Number(/about (\d+) min/.exec(text)![1]) : null);

  // 15 stacks, most ~12 s each, one taking ~3 min (the bright-region run that said "a few seconds left" for 2½ min)
  const steps = [12, 11, 13, 12, 180, 12, 11, 12, 13, 12, 11, 12, 12, 13, 40];
  const finishes = steps.map((_, i) => steps.slice(0, i + 1).reduce((a, b) => a + b, 0));

  it("never says 'a few seconds left' for long, and never grows back from it", () => {
    const texts = shown(finishes);
    let run = 0;
    let longest = 0;
    for (const t of texts) {
      run = t === "a few seconds left" ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    expect(longest).toBeLessThanOrEqual(10);
    texts.forEach((t, i) => {
      if (i > 0 && texts[i - 1] === "a few seconds left") expect(seconds(t) ?? 0).toBeLessThanOrEqual(5);
    });
  });

  it("grows back only after saying it is taking longer than estimated", () => {
    const texts = shown(finishes);
    let last: number | null = null;
    texts.forEach((t, i) => {
      const s = seconds(t);
      if (s !== null && last !== null && s > last) expect(texts[i - 1]).toBe("longer than estimated");
      if (s !== null) last = s;
      else if (t === "longer than estimated") last = null;
    });
    expect(texts).toContain("longer than estimated");
  });

  it("says a few seconds while the last stack finishes on time", () => {
    const even = Array.from({ length: 6 }, (_, i) => (i + 1) * 10);
    expect(shown(even).slice(-3)).toEqual(["a few seconds left", "a few seconds left", "a few seconds left"]);
  });
});

describe("a cold run's time left (walk-1 M7, wave 12 re-check)", () => {
  it("only counts down while the countdown runs, second by second, through a slow first set of stacks", () => {
    // a cold start: the first set of 8 is slow (files read from disk for the first time), the rest twice as fast
    const finishes = [...Array.from({ length: 8 }, (_, i) => 40 + i * 0.2), ...Array.from({ length: 7 }, (_, i) => 60 + i * 2)];
    let anchor: ReturnType<typeof countdown> = null;
    let shown: number | null = null;
    let rises = 0;
    for (let now = 1; now <= finishes[finishes.length - 1]!; now += 1) {
      const done = finishes.filter((t) => t <= now).length;
      anchor = countdown(anchor, done, finishes.length, now, now, { firstAt: done ? finishes[0]! : null, remembered: null, workers: 8 });
      const left = leftAt(anchor, now);
      // a rise is allowed only once the countdown had run out (the work slower than said), never while it runs
      if (shown !== null && left !== null && left > shown && shown > 1) rises += 1;
      shown = left;
    }
    expect(rises).toBe(0);
  });
});
