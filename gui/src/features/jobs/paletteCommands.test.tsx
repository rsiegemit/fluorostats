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
});
