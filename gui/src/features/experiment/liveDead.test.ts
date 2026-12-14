import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { channelCounts, liveDeadProblems, namesDead, namesLive, sameChannelProblem, stainProblem } from "./liveDead";
import type { Draft } from "./draft";

const names = ["Alexa Fluor 488", "PI"];

// gen-gui Must 1: the run's dye rules come from the package's dyes.json, never a hand copy kept in step
describe("Live/Dead channel names, as the package's dyes.json says", () => {
  it("reads a kit the dye table names, and refuses a death marker's FITC as live", () => {
    expect(["SYTO 9", "CFSE", "CellTracker Green CMFDA"].map(namesLive)).toEqual([true, true, true]);
    expect(["Zombie NIR", "LIVE/DEAD Fixable Red", "YOYO-1"].map(namesDead)).toEqual([true, true, true]);
    expect(["Annexin V-FITC", "Caspase-3 488", "Phalloidin-488", "DAPI"].map(namesLive)).toEqual([false, false, false, false]);
  });
  it("holds no dye pattern of its own", () => {
    const source = readFileSync(resolve(__dirname, "liveDead.ts"), "utf8");
    expect(source).not.toMatch(/=\s*\/.+\/[dgimsuy]*;/);
  });
});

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

  it("holds the run when every stack would count a nuclear stain or transmitted light as live or dead by position", () => {
    const none = { live_channel: null, dead_channel: null };
    expect(stainProblem(none, [["Hoechst 33342", "mCherry"]])).toBe(
      "No channel name shows a dead dye, and by position the run would count Hoechst 33342 as dead, which is a nuclear stain or transmitted light, not a live or dead dye. Choose the live and dead channels in the settings.",
    );
    expect(stainProblem(none, [["Brightfield", "Calcein"]])).toBe(
      "No channel name shows a dead dye, and by position the run would count Brightfield as dead, which is a nuclear stain or transmitted light, not a live or dead dye. Choose the live and dead channels in the settings.",
    );
    // named dyes, a laser line outranked by a dye name, and a nuclear stain left beside both: nothing to ask
    expect(stainProblem(none, [names, ["SYTOX Green", "Calcein-AM"], ["DAPI", "Alexa Fluor 488", "PI"], ["488 nm", "561 nm"]])).toBeNull();
    // one stack among others that would: each is then asked about apart (Run's channel question), not the whole run
    expect(stainProblem(none, [names, ["DAPI", "Alexa Fluor 647"]])).toBeNull();
    // chosen in the settings, or nothing read yet, or one channel (said per stack)
    expect(stainProblem({ live_channel: 1, dead_channel: 0 }, [["Hoechst 33342", "mCherry"]])).toBeNull();
    expect(stainProblem(none, [])).toBeNull();
    expect(stainProblem(none, [["Ch1"]])).toBeNull();
    // live given, dead by position onto the nuclear stain
    expect(stainProblem({ live_channel: 1, dead_channel: null }, [["DAPI", "GFP"]])).toContain("count DAPI as dead");
    // dead named, live by position onto transmitted light
    expect(stainProblem(none, [["DIC", "PI", "mCherry"]])).toBeNull();
    expect(stainProblem(none, [["DIC", "PI"]])).toContain("count DIC as live");
    // fixed-cell stains are no live or dead dye for their laser line (dyes.json not_live_dead)
    expect(stainProblem(none, [["Phalloidin-488", "Ki-67 561"]])).toContain("count Ki-67 561 as dead");
    // said as the engine says it: an apoptosis marker or a fixed-cell stain is no nuclear stain
    expect(stainProblem(none, [["Annexin V-FITC", "Ki-67 561"]])).toContain("which is an apoptosis marker or a fixed-cell stain, not a live or dead dye");
  });
});

// Regression (r19 N7): "has one channel, leave it out" beside the question about its planes, which would settle it
describe("the channel counts before the planes are answered", () => {
  it("leave out the files whose unlabelled planes are still to be answered, and count the others", () => {
    const meta = (shape0: number, unlabelled_planes: number, planes: "z" | "channels" | null) => ({ shape: [shape0, 1, 8, 8] as [number, number, number, number], unlabelled_planes, planes });
    const counts = channelCounts([
      ["/d/open.tif", meta(1, 2, null)],
      ["/d/said.tif", meta(2, 2, "channels")],
      ["/d/named.tif", meta(1, 0, null)],
    ]);
    expect([...counts]).toEqual([
      ["/d/said.tif", 2],
      ["/d/named.tif", 1],
    ]);
  });
});
