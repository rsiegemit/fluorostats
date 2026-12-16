import { describe, expect, it } from "vitest";
import labels from "@/test/catalogLabels.json";
import { TOOLS } from "./tools";

// the board's tools that are a command of their own, by that command's id (catalogLabels.json is the served catalog)
const COMMAND_OF: Partial<Record<keyof typeof TOOLS, string>> = { compare: "stats", plan: "power", agreement: "agreement", figure: "figure", score: "validate" };

describe("a board tool's one name (r13 hc L-i)", () => {
  it("is its command's title in the catalog, for every tool that is a command", () => {
    const titles = new Map((labels as { id: string; title: string }[]).map((c) => [c.id, c.title]));
    const named = Object.entries(COMMAND_OF).map(([tool, command]) => [TOOLS[tool as keyof typeof TOOLS].name, titles.get(command!)]);
    expect(named.length).toBe(5);
    for (const [name, title] of named) expect(title).toBe(name);
  });
});
