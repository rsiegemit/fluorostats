import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import { folderOptions, jobOptions, withLeftOut } from "./useSubmitRun";

describe("jobOptions", () => {
  it("sends a manifest run's command options that are set, and none of its manifest settings", () => {
    expect(jobOptions({ workers: "2", channel: 0, surface: "detect" })).toEqual({ workers: "2" });
    expect(jobOptions({ workers: "", channel: 0 })).toEqual({});
    expect(jobOptions({ channel: 0 })).toEqual({});
  });
});

describe("withLeftOut", () => {
  it("sends the files chosen as blanks as --leave-out, and nothing when none were", () => {
    expect(withLeftOut({ channel: 1 }, ["/d/A/blank.tif"])).toEqual({ channel: 1, leave_out: ["/d/A/blank.tif"] });
    expect(withLeftOut({ channel: 1 }, [])).toEqual({ channel: 1 });
  });
});

describe("folderOptions", () => {
  const params = [
    { name: "no_skeleton", default: true },
    { name: "min_branch_length", default: 5 },
    { name: "channel", default: null },
  ] as unknown as Param[];

  it("sends only the settings changed from the command's defaults, so an untouched one is never typed", () => {
    // quant3d refuses --min-branch-length with --no-skeleton even at its default: branches off must still run
    expect(folderOptions(params, { no_skeleton: false, min_branch_length: 5, channel: 1 })).toEqual({ no_skeleton: false, channel: 1 });
    expect(folderOptions(params, { no_skeleton: true, min_branch_length: 8, channel: null })).toEqual({ min_branch_length: 8 });
  });
});
