// A label image's name reads alike in the interface and the engine (ground_truth.named_as_labels):
// both are held to tests/label_names_cases.json (tests/test_ground_truth.py).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isLabelName } from "./libraryModel";

const cases = JSON.parse(readFileSync(resolve(__dirname, "../../../../tests/label_names_cases.json"), "utf8")) as { names: { name: string; label: boolean }[] };

describe("label image names", () => {
  it("read as the engine reads them", () => {
    expect(cases.names.length).toBeGreaterThan(5);
    for (const c of cases.names) expect([c.name, isLabelName(`/data/${c.name}`)]).toEqual([c.name, c.label]);
  });
});
