import { describe, expect, it } from "vitest";
import type { Imaging } from "@/api/types";
import { withTimeAnswer } from "./timeAnswer";

const of = (time_points: number) => ({ shape: [2, 4, 8, 8], time_points }) as unknown as Imaging;

describe("a time-lapse answer (r15 Live/Dead R15-8)", () => {
  it("goes with a run only while a stack has time points", () => {
    const answered = { time_points: "max", workers: "1" };
    expect(withTimeAnswer(answered, new Map([["/d/lapse.tif", of(3)]]))).toEqual(answered);
    // later stacks of another dataset, none a time-lapse: the answer stays behind
    expect(withTimeAnswer(answered, new Map([["/d/one.tif", of(1)]]))).toEqual({ workers: "1" });
    expect(withTimeAnswer({ workers: "1" }, new Map())).toEqual({ workers: "1" });
  });
});
