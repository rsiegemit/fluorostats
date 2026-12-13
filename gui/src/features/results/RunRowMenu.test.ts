import { runRowItems } from "./RunRowMenu";

describe("a run row's menu", () => {
  const job = { id: "j1", output_dir: "/out/run 1", status: "succeeded" as const };
  it("opens the run, shows its folder where the app can, and saves it whole once it finished", () => {
    expect(runRowItems(job, "Run 1", () => {}, "Show in Finder").map((i) => i.label)).toEqual(["Open", "Show in Finder", expect.stringMatching(/everything as a \.zip$/)]);
  });
  it("offers no folder in a browser, and no .zip for a run still going", () => {
    expect(runRowItems({ ...job, status: "running" }, "Run 1", () => {}, null).map((i) => i.key)).toEqual(["open"]);
  });
  it("opens the run from Open", () => {
    const open = vi.fn();
    runRowItems(job, "Run 1", open, null)[0]!.run();
    expect(open).toHaveBeenCalled();
  });
});
