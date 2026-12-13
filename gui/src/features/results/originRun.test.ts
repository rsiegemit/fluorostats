import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { orientContrasts } from "./summaryModel";
import { originRun, ownOrder } from "./TrendSection";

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

describe("the order of a table no run wrote", () => {
  it("puts the base of a series first, as the order dialog does, so its pairs read the others against it (r14 walk-4)", () => {
    const groups = ["Gel B 0.5", "Gel B 1.0", "Gel B 1.5", "Gel A"];
    expect(ownOrder({ groups })).toEqual(["Gel A", "Gel B 0.5", "Gel B 1.0", "Gel B 1.5"]);
    const pair = { metric: "m", a: "Gel A", b: "Gel B 0.5", p: 0.1, q: 0.1, delta: 0.5, nA: 3, nB: 3 } as unknown as Parameters<typeof orientContrasts>[0][number];
    const [oriented] = orientContrasts([pair], ownOrder({ groups }));
    expect([oriented!.a, oriented!.b, oriented!.delta]).toEqual(["Gel B 0.5", "Gel A", -0.5]);
    // the order a run was given wins; groups that form no series keep none
    expect(ownOrder({ groups, order: ["Gel B 1.5", "Gel A"] })).toEqual(["Gel B 1.5", "Gel A"]);
    expect(ownOrder({ groups: ["x", "y"] })).toEqual([]);
    expect(ownOrder(null)).toEqual([]);
  });
});
