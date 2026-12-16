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

const { saved } = vi.hoisted(() => ({ saved: [] as [string, string][] }));
vi.mock("@/lib/download", async (orig) => ({ ...(await orig<typeof import("@/lib/download")>()), downloadUrl: (url: string, filename: string) => void saved.push([url, filename]) }));

describe("a run's .zip", () => {
  it("asks the server for one folder named as the file it saves (r15 desktop X18)", () => {
    runRowItems({ id: "j1", output_dir: "/out/run 1", status: "succeeded" }, "Gel run — Live/Dead: viability?", () => {}, null)
      .find((i) => i.key === "zip")!
      .run();
    const [url, filename] = saved.at(-1)!;
    expect(filename).toBe("Gel run — Live-Dead- viability-.zip");
    expect(new URL(url, "http://x").searchParams.get("name")).toBe(filename);
  });
});
