import { namesASession } from "./sampleNames";

// The same names tests/test_sample_names.py holds `sample_names.names_a_session` to: the package's rule (units.json), not a copy.
describe("a folder name that says when or which batch", () => {
  it("is no condition: a date, a bare number, a label word's number", () => {
    for (const n of ["2026-03-01", "20260301", "15.01.2026", "batch 2", "Rep_3", "Plate A", "plate_B", "7"]) expect(namesASession(n)).toBe(true);
    for (const n of ["Ctrl", "Drug A", "Plate AB", "Day 1", "2026-03-01 Ctrl"]) expect(namesASession(n)).toBe(false);
  });
});
