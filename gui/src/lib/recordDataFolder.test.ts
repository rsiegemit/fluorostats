import { readRecord } from "./record";

// r31 real-data R31-1: a run's record carries the dataset folder at the top and in its manifest; the Record says it once.
describe("the dataset folder in the Record's settings", () => {
  const folder = "/d/Gel A";
  const manifest = { title: "T", groups: [] };
  const rows = (config: Record<string, unknown>) => readRecord({ tool: "depth", ...config })!.settings.filter((s) => s.key === "data_folder");

  it("is listed once when the run records it at the top and in its manifest", () => {
    expect(rows({ data_folder: folder, resolved: { ...manifest, data_folder: folder } })).toHaveLength(1);
  });

  it("is listed once when only the top of the record has it", () => {
    expect(rows({ data_folder: folder, resolved: manifest })).toHaveLength(1);
    expect(rows({ data_folder: folder })).toHaveLength(1);
  });
});
