import { describe, expect, it } from "vitest";
import type { Draft } from "./model";
import { liveDeadProblems, sameChannelProblem } from "./liveDead";

const names = ["Alexa Fluor 488", "PI"];

describe("Live/Dead channels, checked before the run", () => {
  it("refuses one channel for both live and dead, naming it and the other to choose", () => {
    expect(sameChannelProblem({ live_channel: 0, dead_channel: 0 }, names)).toBe("Live and dead are the same channel (Alexa Fluor 488): choose PI for dead.");
    expect(sameChannelProblem({ live_channel: 1, dead_channel: 1 }, names)).toBe("Live and dead are the same channel (PI): choose Alexa Fluor 488 for live.");
    expect(sameChannelProblem({ live_channel: 0, dead_channel: 1 }, names)).toBeNull();
    expect(sameChannelProblem({ live_channel: null, dead_channel: 0 }, names)).toBeNull();
    expect(sameChannelProblem({ live_channel: 2, dead_channel: 2 }, [])).toBe("Live and dead are the same channel (Channel 3): choose another for dead.");
  });

  it("marks each condition's stacks with one channel, which have no live and dead to count", () => {
    const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
    const draft: Draft = {
      folder: null,
      control: null,
      conditions: [
        { id: "a", name: "Day 1", color: 0, blanks: [], stacks: [stack("s1", "/d/1/a.tif"), stack("s2", "/d/1/dapi.tif")] },
        { id: "b", name: "Day 5", color: 1, blanks: [], stacks: [stack("s3", "/d/5/b.tif")] },
      ],
    };
    const channels = new Map([
      ["/d/1/a.tif", 2],
      ["/d/1/dapi.tif", 1],
      ["/d/5/b.tif", 2],
    ]);
    const [one] = liveDeadProblems(draft, channels, { live_channel: null, dead_channel: null });
    expect(liveDeadProblems(draft, channels, { live_channel: null, dead_channel: null })).toHaveLength(1);
    expect(one).toMatchObject({ conditionId: "a", stackIds: ["s2"], blank: false });
    expect(one!.text).toBe("dapi.tif has one channel, so it has no live and dead channels to count. Leave it out, or choose a stack imaged with both.");
    // a channel chosen past a stack's channels
    const [past] = liveDeadProblems(draft, new Map([["/d/5/b.tif", 2]]), { live_channel: 0, dead_channel: 2 });
    expect(past!.text).toBe("b.tif has 2 channels, so it has no channel 3 for dead. Leave it out, or choose its channels again.");
  });
});
