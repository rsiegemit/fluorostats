import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splitByName } from "./sampleNames";

// The splits the package's sample_names.split_by_name gives (tests/test_sample_names.py): one rule for both.
const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/sample_names_cases.json"), "utf8")) as { cases: { files: string[]; split: [string, string[]][] | null }[] };

describe("the package's split by name", () => {
  it.each(cases.map((c) => [c.files.join(", "), c] as const))("splits %s as the package does", (_, c) => {
    expect(splitByName(c.files)).toEqual(c.split);
  });
});
