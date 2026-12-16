import { describe, expect, it } from "vitest";
import { fromExplore, givenValues } from "./useExperimentSetup";

describe("the values Experiment set rather than the person", () => {
  const chosen = { channel: 0, signal_label: "Signal", auc_windows_um: [[0, 100], [0, 200], "full"] };

  it("names each by where it came from: the stacks' depth, the channel's name, Explore", () => {
    const windowed = { ...chosen, auc_windows_um: [[0, 100], "full"] };
    const labelled = { ...windowed, signal_label: "Alexa Fluor 488" };
    const given = givenValues(chosen, [[windowed, "the stacks' depth"], [labelled, "the channel's name"]], { channel: 0 }, undefined);
    expect(given?.values).toEqual({ channel: 0, auc_windows_um: [[0, 100], "full"], signal_label: "Alexa Fluor 488" });
    expect(given?.from).toBe("Explore");
    expect(given?.fromEach).toEqual({ auc_windows_um: "the stacks' depth", signal_label: "the channel's name" });
  });

  it("never counts a value the person set as given", () => {
    const labelled = { ...chosen, signal_label: "Mine" };
    expect(givenValues(chosen, [[labelled, "the channel's name"]], null, { signal_label: "Mine" })).toBeUndefined();
  });

  it("counts Explore's own values for its stack as set from there, never as changes, when nothing was tuned (r12 paper L3)", () => {
    const own = { channel: 1, signal_label: "Alexa Fluor 488" };
    const untuned = fromExplore({ tunedOn: null, tunedFor: "depth", tuned: own }, "depth", own);
    expect(untuned).toEqual({ tuned: own, from: "the stack in Explore" });
    const given = givenValues({ ...chosen, ...own }, [], untuned.tuned, own, untuned.from);
    expect(given).toEqual({ values: own, from: "the stack in Explore" });
    // a tune named by its line keeps "Explore"; another analysis's values are nothing of this one
    expect(fromExplore({ tunedOn: "/d/a.oib", tunedFor: "depth", tuned: own }, "depth", own)).toEqual({ tuned: own, from: "Explore" });
    expect(fromExplore({ tunedOn: null, tunedFor: "domains", tuned: own }, "depth", own).tuned).toBeNull();
    expect(fromExplore({ tunedOn: null, tunedFor: "depth", tuned: own }, null, own).tuned).toBeNull();
  });

  it("counts the channel's name as given over a default Explore carried, never as a change (r13 desktop N1)", () => {
    // Explore hands every value of its analysis over, the dye's default name among them; the fill then names the dye
    const carried = { ...chosen };
    const labelled = { ...chosen, signal_label: "Alexa Fluor 488" };
    const given = givenValues(chosen, [[labelled, "the channel's name"]], carried, carried, "the stack in Explore");
    expect(given?.values.signal_label).toBe("Alexa Fluor 488");
    expect(given?.fromEach).toEqual({ signal_label: "the channel's name" });
  });

  it("is nothing when nothing was set for the person", () => {
    expect(givenValues(chosen, [[chosen, "the stacks' depth"]], null, undefined)).toBeUndefined();
  });
});
