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
    { id: "modality", label: "Measures by stain", help: "", takes: ["group", "modality", "metric"], defaults: { group: "condition", modality: "modality" }, required: ["group", "modality", "metric"] },
    { id: "lollipop", label: "Lollipop", help: "", takes: ["label", "value"], defaults: { label: "label", value: "fold_change_median" }, required: ["label", "value"] },
  ],
  column_defaults: { group: ["group", "condition"], label: ["metric"] },
  outputs: [],
};

describe("the kinds of figure a table can draw", () => {
  it("leaves out a kind whose own column the table lacks, with no fallback it has", () => {
    // a depth run's per-stack table: no stain column, no effect sizes
    expect(drawableVariants(kinds, ["condition", "stack", "auc_normalized"]).map((v) => v.id)).toEqual(["box"]);
    expect(drawableVariants(kinds, ["condition", "modality", "area"]).map((v) => v.id)).toEqual(["box", "modality"]);
    // a fallback column counts ("metric" for the labels)
    expect(drawableVariants(kinds, ["metric", "fold_change_median"]).map((v) => v.id)).toEqual(["lollipop"]);
  });

  it("keeps the kind chosen, and every kind when no table is known", () => {
    expect(drawableVariants(kinds, ["condition"], "modality").map((v) => v.id)).toEqual(["box", "modality"]);
    expect(drawableVariants(kinds, []).map((v) => v.id)).toEqual(["box", "modality", "lollipop"]);
  });
});
