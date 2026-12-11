import { describe, expect, it } from "vitest";
import { actionCommands } from "./paletteCommands";
import { rank } from "./paletteModel";

const commands = actionCommands(() => () => {});
const found = (query: string) => rank(commands, query).map((r) => r.item.id);

describe("the palette's commands", () => {
  it("finds a figure, the settings and a sweep by the words people type", () => {
    expect(found("fig")[0]).toBe("figures");
    expect(found("settings")[0]).toBe("settings");
    expect(found("preferences")[0]).toBe("settings");
    expect(found("sweep")[0]).toBe("sweep");
    expect(found("export pdf")).toContain("figures");
  });

  it("finds planning, comparing, Methods, exporting and two factors by their words, never a run strewn with the letters", () => {
    expect(found("plan")[0]).toBe("plan");
    expect(found("power")[0]).toBe("plan");
    expect(found("sample size")[0]).toBe("plan");
    expect(found("compare")[0]).toBe("compare");
    expect(found("methods")[0]).toBe("record");
    expect(found("export")[0]).toBe("tables");
    expect(found("make a figure")[0]).toBe("make-figure");
    expect(found("two factors")).toContain("open-table");
  });

  it("opens Compare, Plan and a figure on the board of the run on screen, else the latest", () => {
    const to: string[] = [];
    const go = (t: string) => () => void to.push(t);
    for (const id of ["compare", "plan", "make-figure"]) actionCommands(go, "job=7").find((c) => c.id === id)!.run();
    actionCommands(go).find((c) => c.id === "plan")!.run();
    expect(to).toEqual(["/results?job=7&tool=compare", "/results?job=7&tool=plan", "/results?job=7&tool=figure", "/results?tool=plan"]);
  });
});
