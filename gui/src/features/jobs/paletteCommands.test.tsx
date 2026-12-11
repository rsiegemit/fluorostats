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
    expect(found("make a figure")[0]).toBe("figures");
    expect(found("two factors")).toContain("open-table");
  });
});
