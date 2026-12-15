import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { namesASession } from "./sampleNames";

// The same names tests/test_sample_names.py holds `sample_names.names_a_session` to: the package's rule (units.json), not a copy.
const { session } = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/replicate_words_cases.json"), "utf8")) as { session: [string, boolean][] };

describe("a folder name that says when or which batch", () => {
  it.each(session)("%s: %s", (name, isSession) => {
    expect(namesASession(name)).toBe(isSession);
  });
});
