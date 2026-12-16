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

// r38 real-data N1: a 3D or 2D coverage run filled from an experiment records its conditions (`resolved.groups`) and the folder it read
// (`input_dir`); a depth run records the dataset folder in `data_folder`. The Record names the folder read either way.
describe("the folder a coverage run read, with its conditions given by the experiment", () => {
  it("is listed as the input folder, once, beside the conditions the run resolved", () => {
    const r = readRecord({ tool: "quant3d", input_dir: "/d/Gel A", conditions: "/j/conditions.json", resolved: { groups: [{ name: "A", stacks: [{ path: "/d/Gel A/A/s.tif" }] }] } })!;
    expect(r.inputs.filter((i) => i.label === "Input folder")).toEqual([{ label: "Input folder", paths: ["/d/Gel A"] }]);
    expect(r.settings.some((s) => s.key === "input_dir")).toBe(false);
  });
});
