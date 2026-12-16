import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { namesASession, namesSessions } from "./sampleNames";

// The same names tests/test_sample_names.py holds `sample_names.names_a_session` to: the package's rule (units.json), not a copy.
const { session, sessions } = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/replicate_words_cases.json"), "utf8")) as { session: [string, boolean][]; sessions: [string[], boolean][] };

describe("a folder name that says when or which batch", () => {
  it.each(session)("%s: %s", (name, isSession) => {
    expect(namesASession(name)).toBe(isSession);
  });
});

describe("sibling folders that say when or which batch", () => {
  it.each(sessions)("%j: %s", (folders, isSession) => {
    expect(namesSessions(folders)).toBe(isSession);
  });
});
