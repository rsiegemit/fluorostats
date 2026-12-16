import { readRecord } from "./record";

describe("a repeat's record", () => {
  it("says what the repeat changed in the form's words and which run it repeats, never as raw settings (r13 walk-3 R13-7)", () => {
    const params = [{ name: "threshold_scale", label: "Sensitivity", help: "", kind: "number", default: 1 }];
    const config = { tool: "x", status: "complete", threshold_scale: 1.3, sweep: { setting: "threshold_scale", value: 1.3, parent: "/runs/a/output" } };
    const r = readRecord(config, [{ id: "x", title: "X", params }] as never)!;
    expect(r.sweep).toEqual({ at: "Sensitivity 1.3", parent: "/runs/a/output" });
    expect(r.settings.some((s) => /sweep/i.test(s.label))).toBe(false);
    expect(readRecord({ tool: "x" }, [])!.sweep).toBeNull();
  });
});
