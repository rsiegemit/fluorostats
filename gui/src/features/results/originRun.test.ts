import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { originRun } from "./TrendSection";

const job = (id: string, kind: string, output_dir: string, parent: string | null = null) => ({ id, kind, output_dir, parent }) as unknown as Job;

describe("the run a derived run's conditions come from", () => {
  it("walks a side run's parents to the analysis run, so an agreement on a joined table keeps that run's colours and control", () => {
    const jobs = [job("a", "viability", "/r/run"), job("j", "join", "/r/run joined", "a"), job("g", "agreement", "/r/run joined agreement", "j")];
    expect(originRun(jobs, "/r/run joined agreement")).toBe("/r/run");
    expect(originRun(jobs, "/r/run joined")).toBe("/r/run");
    expect(originRun(jobs, "/r/run")).toBeNull();
    expect(originRun(jobs, null)).toBeNull();
    // a loop of parents ends
    expect(originRun([job("x", "join", "/x", "y"), job("y", "join", "/y", "x")], "/x")).toBeNull();
  });
});
