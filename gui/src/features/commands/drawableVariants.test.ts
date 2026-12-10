import type { Command } from "@/api/types";
import { drawableVariants } from "./commandModel";

const kinds: Command = {
  id: "figure",
  title: "Make a figure",
  summary: "",
  input: "table",
  params: [],
  variants: [
    { id: "box", label: "Box plot", help: "", takes: ["group", "metric"], defaults: { group: "condition" }, required: ["group", "metric"] },
    { id: "modality", label: "Measures by stain", help: "", takes: ["group", "modality", "metric"], defaults: { group: "condition", modality: "modality" }, required: ["group", "modality", "metric"], offered_with: ["modality"] },
    { id: "lollipop", label: "Lollipop", help: "", takes: ["label", "value"], defaults: { label: "label", value: "fold_change_median" }, required: ["label", "value"] },
  ],
  column_defaults: { group: ["group", "condition"], label: ["metric"] },
  outputs: [],
};

describe("the kinds of figure offered for a table", () => {
  it("leave out a kind whose stain column the table lacks (a depth run's table)", () => {
    expect(drawableVariants(kinds, ["condition", "stack", "auc_normalized"]).map((v) => v.id)).toEqual(["box", "lollipop"]);
    expect(drawableVariants(kinds, ["condition", "modality", "area"]).map((v) => v.id)).toEqual(["box", "modality", "lollipop"]);
  });

  it("keep the kind chosen, and every kind when no table is known", () => {
    expect(drawableVariants(kinds, ["condition"], "modality").map((v) => v.id)).toEqual(["box", "modality", "lollipop"]);
    expect(drawableVariants(kinds, []).map((v) => v.id)).toEqual(["box", "modality", "lollipop"]);
  });
});
