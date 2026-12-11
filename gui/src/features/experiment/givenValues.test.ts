import { describe, expect, it } from "vitest";
import { givenValues } from "./useExperimentSetup";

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

  it("is nothing when nothing was set for the person", () => {
    expect(givenValues(chosen, [[chosen, "the stacks' depth"]], null, undefined)).toBeUndefined();
  });
});
