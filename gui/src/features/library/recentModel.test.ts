import { describe, expect, it } from "vitest";
import type { Job } from "@/api/types";
import { recentCards } from "./recentModel";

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
    const cards = recentCards(["/d/Lab 19.11.2026/ALMA 1%/a.oib", "/d/Lab 19.11.2026/GelMA/g.oib", "/d/Lab 19.11.2026/ALMA 1%/b.oib"], []);
    expect(cards.map((c) => [c.name, c.context, c.opened.length])).toEqual([
      ["ALMA 1%", "Lab", 2],
      ["GelMA", "Lab", 1],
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
