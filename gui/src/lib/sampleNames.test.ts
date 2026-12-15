import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { guessConditionLevel, namesALevel } from "@/features/experiment/fillLevels";
import { isNotCondition, splitByName } from "./sampleNames";

// The splits the package's sample_names.split_by_name gives (tests/test_sample_names.py): one rule for both.
const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/sample_names_cases.json"), "utf8")) as { cases: { files: string[]; each?: number; split: [string, string[]][] | null }[] };

// Whether a name says which replicate, batch or day, never what was done: tests/test_sample_names.py holds the package to the same cases.
const named = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/replicate_words_cases.json"), "utf8")) as { word: [string, boolean][]; level: [string, boolean][] };

describe("the replicate words the package serves", () => {
  it.each(named.word)("reads the file-name word %s as no condition: %s", (word, is) => {
    expect(isNotCondition(word)).toBe(is);
  });
  it.each(named.level)("reads the folder level name %s as which replicate, batch or day: %s", (name, is) => {
    expect(namesALevel(name)).toBe(is);
  });
  it("guesses no level where one holds mice, as before: \"mouse 1\" may be what was done", () => {
    expect(guessConditionLevel([["mouse 1", "Ctrl"], ["mouse 1", "Drug"], ["mouse 2", "Ctrl"], ["mouse 2", "Drug"]])).toBeNull();
    expect(guessConditionLevel([["run 1", "Ctrl"], ["run 1", "Drug"], ["run 2", "Ctrl"], ["run 2", "Drug"]])).toBe(1);
  });
});

describe("the package's split by name", () => {
  it.each(cases.map((c) => [c.files.join(", "), c] as const))("splits %s as the package does", (_, c) => {
    expect(splitByName(c.files, c.each)).toEqual(c.split);
  });
});
