import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(__dirname, "TablesTab.module.css"), "utf8");

/** Every declaration block of the top-level rule `.name { … }`. */
const blocks = (name: string) => [...css.matchAll(new RegExp(String.raw`^\.${name} \{([^}]*)\}`, "gm"))].map((m) => m[1]!);

describe("the Tables tab's styles", () => {
  it("keep the table chooser in the toolbar: the Columns pop-up has classes of its own", () => {
    // the chooser's slot once shared `.picker` with the pop-up, which made it a fixed, bordered box at every size
    const picker = blocks("picker");
    expect(picker).toHaveLength(1);
    expect(picker[0]).not.toMatch(/position\s*:\s*fixed|border\s*:/);
    expect(blocks("columns").join("")).toMatch(/position\s*:\s*fixed/);
  });
});
