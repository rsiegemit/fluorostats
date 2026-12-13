import { readRecord } from "./record";

// r15 timecourse L20: "Stacks at once 8" where the user left it Automatic
describe("the stacks a run measured at once", () => {
  const workers = { name: "workers", label: "Stacks at once", kind: "text" };
  const record = (config: Record<string, unknown>) => readRecord({ tool: "depth", resolved: { groups: [] }, ...config }, [{ id: "depth", title: "Dye", params: [workers] }] as never)!.settings;
  it("reads Automatic with the count the run chose, when it chose it", () => {
    expect(record({ workers: 8, workers_auto: true }).map((s) => [s.label, s.value])).toEqual([["Stacks at once", "Automatic (8)"]]);
  });
  it("reads the count given, when given", () => {
    expect(record({ workers: 2, workers_auto: false }).map((s) => [s.label, s.value])).toEqual([["Stacks at once", "2"]]);
  });
});
