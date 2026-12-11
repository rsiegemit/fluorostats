import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { byDataset, menuDatasets, recentCards } from "./recentModel";

const run = (id: string, source: string | null, kind: Job["kind"] = "domains"): Job => ({
  id,
  kind,
  label: "",
  status: "succeeded",
  created: 0,
  started: 0,
  finished: 1,
  returncode: 0,
  output_dir: `/o/${id}`,
  total: 3,
  done: 3,
  error: null,
  source,
});

describe("the Recent screen's cards", () => {
  it("lists the folders of the stacks opened last first, each named with its dataset", () => {
    const cards = recentCards(["/d/Lab 19.11.2026/Agar 1%/a.oib", "/d/Lab 19.11.2026/Glass/g.oib", "/d/Lab 19.11.2026/Agar 1%/b.oib"], []);
    expect(cards.map((c) => [c.name, c.context, c.opened.length])).toEqual([
      ["Agar 1%", "Lab", 2],
      ["Glass", "Lab", 1],
    ]);
  });

  it("adds the datasets of recent runs that no opened folder belongs to, once each, and never a side run's file", () => {
    const jobs = [run("a", "/d/Gels 2026-11-19"), run("b", "/d/Gels 2026-11-19"), run("c", "/d/Lab"), run("p", "/o/a/x.csv", "power"), run("n", null)];
    const cards = recentCards(["/d/Lab/A/a.oib"], jobs);
    expect(cards.map((c) => c.name)).toEqual(["A", "Gels"]);
    expect(cards[1]).toMatchObject({ path: "/d/Gels 2026-11-19", context: null, opened: [] });
  });

  it("shows six at most", () => {
    const jobs = Array.from({ length: 9 }, (_, i) => run(String(i), `/d/set ${i}`));
    expect(recentCards([], jobs)).toHaveLength(6);
    expect(recentCards([], [])).toEqual([]);
  });
});

describe("the Recent screen's cards by dataset", () => {
  it("lists a condition folder as its dataset, once for all its conditions, its stacks opened newest first", () => {
    const cards = recentCards(["/d/Gels/Treated/t1.oib", "/e/flat/x.tif", "/d/Gels/Control/c1.oib", "/d/Gels/Treated/t2.oib"], [run("1", "/d/Gels")]);
    const datasets = new Map([
      ["/d/Gels/Treated", "/d/Gels"],
      ["/d/Gels/Control", "/d/Gels"],
      ["/e/flat", "/e/flat"],
    ]);
    expect(byDataset(cards, datasets)).toEqual([
      { path: "/d/Gels", name: "Gels", context: null, opened: ["/d/Gels/Treated/t1.oib", "/d/Gels/Treated/t2.oib", "/d/Gels/Control/c1.oib"] },
      { path: "/e/flat", name: "flat", context: "e", opened: ["/e/flat/x.tif"] },
    ]);
  });

  it("keeps a folder whose dataset is not known yet as it is", () => {
    const cards = recentCards(["/d/Gels/Treated/t1.oib"], []);
    expect(byDataset(cards, new Map())).toEqual(cards);
  });
});

describe("Open Recent's datasets", () => {
  it("lists the datasets opened first, then other folders, a condition folder of a known dataset as that dataset, each once", () => {
    // an older build recorded the condition folders of a dataset it ran, not the dataset
    const stacks = ["/d/Gels/Treated/t1.oib", "/d/Gels/Control/c1.oib", "/e/Lab Gel Dextran/A/a.oib", "/f/loose/x.tif"];
    const jobs = [run("1", "/d/Gels"), run("2", "/d/Gels/Treated", "figure")];
    expect(menuDatasets(["/e/Lab Gel Dextran"], recentCards(stacks, jobs), jobs)).toEqual([
      { path: "/e/Lab Gel Dextran", label: "Lab Gel Dextran" },
      { path: "/d/Gels", label: "Gels" },
      { path: "/f/loose", label: "loose — f" },
    ]);
    expect(menuDatasets([], [], [])).toEqual([]);
  });
});
