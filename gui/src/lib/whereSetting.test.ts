import { describe, expect, it } from "vitest";
import labelsJson from "@/test/catalogLabels.json";
import { CATALOG } from "@/test/catalog";
import { switchOf } from "@/components/settingsModel";
import { settingLayout } from "./settingLayout";
import { SAVE_LABELS, whereSetting } from "./whereSetting";
import { runChoiceHelp } from "@/features/commands/FileSetting";

type Entry = { id: string; params: { name: string; label: string; kind: string; advanced: boolean; needs?: string | null }[] };
const analyses = (labelsJson as Entry[]).filter((e) => CATALOG.some((a) => a.id === e.id));

// The Score dialog sent people to "More settings" for a switch that sits under "Output" (design r3 R3-3).
describe("where a sentence sends a person for a setting", () => {
  const having = analyses.filter((a) => a.params.some((p) => p.name === SAVE_LABELS));

  it("is where the form shows it, in every analysis that saves label images", () => {
    expect(having.length).toBeGreaterThan(0);
    for (const a of having) {
      const layout = settingLayout(a.params.filter((p) => p.advanced && !switchOf(p, a.params)));
      const holder = layout.find((g) => g.params.some((p) => p.name === SAVE_LABELS))!;
      expect(whereSetting(SAVE_LABELS), a.id).toBe(holder.fold ? `under ${holder.label}` : "with the first settings");
    }
  });

  it("names that place in the run list's help, never a group that does not hold it", () => {
    expect(whereSetting(SAVE_LABELS)).toBe("under Output");
    expect(runChoiceHelp(0, 0)).toContain("(under Output)");
    expect(runChoiceHelp(0, 0)).not.toContain("More settings");
    expect(whereSetting("not_a_setting")).toBe("under More settings");
  });
});
