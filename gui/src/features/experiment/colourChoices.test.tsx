import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { colourName, rampHex } from "@/lib/color";
import { colourChoices } from "./ColorDot";
import { emptyDraft, reducer } from "./model";

// design r4 R4-6: GelMA drawn gold (the ordered series' first step) was spoken "Gold" on its dot, while its menu ticked
// "Sky blue" and offered no gold
const palette = JSON.parse(readFileSync(join(process.cwd(), "../src/fluorostats/condition_colors.json"), "utf8")) as { series: string[]; ramp: string[] };

describe("the colour menu", () => {
  it("offers the colour drawn, named as drawn and ticked, when it is none of the slots", () => {
    const gold = rampHex(palette.ramp, 0, 4);
    const auto = vi.fn();
    const choices = colourChoices({ color: 0, colorChosen: false }, gold, palette.series, vi.fn(), auto);
    expect(choices[0]).toMatchObject({ name: `${colourName(gold, palette.series, palette.ramp)} (automatic)`, colour: gold.toLowerCase(), checked: true });
    expect(choices[0]!.name).toMatch(/^Gold/);
    expect(choices.filter((o) => o.checked)).toHaveLength(1);
    choices[0]!.choose();
    expect(auto).toHaveBeenCalled();
  });

  it("ticks the slot itself when the condition is drawn in it, or the user chose it", () => {
    const inSlot = colourChoices({ color: 1, colorChosen: false }, palette.series[1], palette.series, vi.fn(), vi.fn());
    expect(inSlot.map((o) => o.checked).indexOf(true)).toBe(1);
    expect(inSlot[0]!.name).toBe("Sky blue");
    const chosen = colourChoices({ color: 3, colorChosen: true }, palette.series[3], palette.series, vi.fn(), vi.fn());
    expect(chosen.find((o) => o.checked)!.name).toBe("Vermillion");
  });

  it("goes back to the run's own colour when that is chosen", () => {
    const d = reducer(reducer(emptyDraft(), { type: "addCondition" }), { type: "addCondition" });
    const id = d.conditions[0]!.id;
    const chosen = reducer(d, { type: "setColor", id, color: 4 });
    expect(chosen.conditions[0]!.colorChosen).toBe(true);
    expect(reducer(chosen, { type: "autoColor", id }).conditions[0]!.colorChosen).toBe(false);
  });
});

describe("the colour menu's swatches (design r5 R5-6)", () => {
  it("are named once, never with their name again as their description", async () => {
    const { render, screen, fireEvent } = await import("@testing-library/react");
    const { ColorDot } = await import("./ColorDot");
    render(<ColorDot condition={{ id: "a", name: "GelMA", color: 0, stacks: [], blanks: [] } as never} dispatch={() => {}} colorable />);
    fireEvent.click(screen.getByRole("button", { name: /^Colour of GelMA/ }));
    const radio = screen.getByRole("radio", { name: "Sky blue" });
    expect(radio).toHaveAccessibleName("Sky blue");
    // a title beside an aria-label becomes the description too: the name now comes from the title alone
    expect(radio).not.toHaveAttribute("aria-label");
    expect(radio).not.toHaveAttribute("aria-describedby");
  });
});
