import { describe, expect, it } from "vitest";
import { jobOptions } from "./useSubmitRun";

describe("jobOptions", () => {
  it("sends a manifest run's command options that are set, and none of its manifest settings", () => {
    expect(jobOptions({ workers: "2", channel: 0, surface: "detect" })).toEqual({ workers: "2" });
    expect(jobOptions({ workers: "", channel: 0 })).toEqual({});
    expect(jobOptions({ channel: 0 })).toEqual({});
  });
});
