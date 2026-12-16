import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(__dirname, "ConditionRow.module.css"), "utf8");
/** The compact layout (windows under 900 px tall), from its media query on. */
const compact = css.slice(css.indexOf("@media (max-height: 899px)"));
/** Where in the compact layout the first rule over exactly `.name` that sets `property` to `value` starts; -1 if none. */
const ruleAt = (name: string, value: string) => compact.search(new RegExp(String.raw`^\s*\.${name} \{[^}]*(?:^|[;\s])color\s*:\s*${value.replace(/[()]/g, "\\$&")}\s*;`, "m"));

describe("a stack tile's label in the compact layout", () => {
  it("keeps the field's whole label hidden under its short caption: the caption is never drawn over it", () => {
    expect(css).toContain("@media (max-height: 899px)");
    // the compact `.tileName` inks its text; a `.tileNameUnder` after it must hide the text again, or both are drawn
    const inked = ruleAt("tileName", "var(--ink)");
    expect(inked).toBeGreaterThanOrEqual(0);
    expect(ruleAt("tileNameUnder", "transparent")).toBeGreaterThan(inked);
  });
});
