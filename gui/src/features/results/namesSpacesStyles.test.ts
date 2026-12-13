import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The declarations of the top-level rule `.name { … }` in a stylesheet. */
const rule = (file: string, name: string) => {
  const css = readFileSync(join(__dirname, file), "utf8");
  return [...css.matchAll(new RegExp(String.raw`^\.${name} \{([^}]*)\}`, "gm"))].map((m) => m[1]!).join("");
};

// r15 timecourse R15-5: "Gel  no dye (1).oib" shown with one space is not the file's name
describe("a file's name is shown with its spaces as they are", () => {
  it("in the Record's files read", () => {
    expect(rule("RecordTab.module.css", "path")).toMatch(/white-space:\s*(pre-wrap|break-spaces)/);
  });
  it("in Explore's rail of stacks and in the file list", () => {
    expect(rule("../library/StackRail.module.css", "label")).toMatch(/white-space:\s*(pre-wrap|break-spaces)/);
    expect(rule("../library/FileList.module.css", "name")).toMatch(/white-space:\s*(pre|pre-wrap|break-spaces);/);
  });
});
