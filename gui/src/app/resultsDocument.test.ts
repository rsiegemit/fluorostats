import type { Job } from "@/api/types";
import { recordDataFolder, recordTitle, resultsDataFolder, resultsDocumentName } from "./resultsDocument";

const job = (id: string, kind: string, source: string | null, label = `Run ${id}`, output_dir = `/runs/${id}`) => ({ id, kind, source, label, output_dir }) as unknown as Job;
const at = (query: string) => new URLSearchParams(query);

describe("the Results title", () => {
  const jobs = [
    job("a", "domains", "/data/Gel study 19.11.2026"),
    job("b", "table", "/runs/out/stack_metrics.csv"),
    job("c", "viability", null, "Cells over a week"),
    job("d", "domains", "/data/Сравнение 試料"),
  ];

  it("names the open run's data folder, its date dropped as everywhere", () => {
    expect(resultsDocumentName(at("job=a"), jobs)).toBe("Gel study");
  });
  it("names a table command's file, without its extension", () => {
    expect(resultsDocumentName(at("job=b"), jobs)).toBe("stack_metrics");
  });
  it("names a command on a run's table after that run's data, through a table of a table too", () => {
    const derived = [
      job("v", "viability", "/data/Cells 01.12.2026", "Run v", "/runs/v"),
      job("s", "stats", "/runs/v/viability_per_stack.csv", "Compare", "/runs/s"),
      job("g", "agreement", "/runs/s/pairwise.csv", "Agree", "/runs/g"),
      job("x", "stats", "/runs/x/own.csv", "Loop", "/runs/x"),
    ];
    expect(resultsDocumentName(at("job=s"), derived)).toBe("Cells");
    expect(resultsDocumentName(at("job=g"), derived)).toBe("Cells");
    expect(resultsDocumentName(at("job=x"), derived)).toBe("own"); // its own table: never loops
    expect(resultsDocumentName(at("job=s"), derived.slice(1))).toBe("viability_per_stack"); // the run is gone
    // a score of a run reads the run's whole folder: named after its data, never "output" (r13 walk-4)
    const scored = [job("q", "quant3d", "/data/Nuclei 02.12.2026", "Run q", "/runs/q/output"), job("w", "validate", "/runs/q/output/", "Score", "/runs/w/output")];
    expect(resultsDocumentName(at("job=w"), scored)).toBe("Nuclei");
  });
  it("names a run that recorded no source by its own name", () => {
    expect(resultsDocumentName(at("job=c"), jobs)).toBe("Cells over a week");
  });
  it("keeps any script and language whole", () => {
    expect(resultsDocumentName(at("job=d"), jobs)).toBe("Сравнение 試料");
  });
  it("names a results folder opened from disk, and a table opened on its own page", () => {
    expect(resultsDocumentName(at("path=/disk/Old run 2025-01-02"), jobs)).toBe("Old run");
    expect(resultsDocumentName(at("job=a&tablePath=/runs/out/conditions.csv"), jobs)).toBe("conditions");
  });
  it("names a results folder opened from disk by its record's title, never a script's folder name (r13 walk-1 M-k)", () => {
    const title = recordTitle({ tool: "depth", resolved: { title: " Dye penetration: Gel A vs Gel B " } });
    expect(resultsDocumentName(at("path=/disk/depth_surface_registered"), jobs, null, title)).toBe("Dye penetration: Gel A vs Gel B");
    expect(recordTitle({ title: "Top" })).toBe("Top");
    // a record that names the stacks it read is named by their dataset, as its job's run is, though they moved since (r15 Live/Dead L-n)
    const read = recordDataFolder({ files_read: { stacks: ["/data/Copy LD/A/a1.tif", "/data/Copy LD/B/b1.tif"] } });
    expect(read).toBe("/data/Copy LD");
    expect(resultsDocumentName(at("path=/out/Copy run results"), jobs, null, "Copy run", read)).toBe("Copy LD");
    expect(resultsDocumentName(at("path=/out/Copy run results"), jobs, "/data/Copy LD", "Copy run", "/data/Copy LD/A")).toBe("Copy LD");
    expect(recordDataFolder({ files_read: {} })).toBeNull();
    // a one-condition run: the stacks' common folder is the condition ("Ctrl"), the record's data_folder the dataset (r29 walk-huvec L-n)
    const one = { data_folder: "/data/Gel study", files_read: { stacks: ["/data/Gel study/Ctrl/a1.tif", "/data/Gel study/Ctrl/a2.tif"] } };
    expect(recordDataFolder(one)).toBe("/data/Gel study");
    expect(recordDataFolder({ files_read: one.files_read })).toBe("/data/Gel study/Ctrl");
    expect(recordDataFolder({ data_folder: "", files_read: one.files_read })).toBe("/data/Gel study/Ctrl");
    expect([recordTitle({ resolved: { title: "" } }), recordTitle(null), recordTitle({ resolved: 3 })]).toEqual([null, null, null]);
  });
  it("names a one-condition run after its dataset, never its condition's folder, once the engine has said which", () => {
    const one = [job("o", "quant3d", "/data/Lab Gel Dextran/Only condition"), job("t", "stats", "/runs/o/per_file.csv", "Compare", "/runs/t")];
    expect(resultsDataFolder(at("job=o"), one)).toBe("/data/Lab Gel Dextran/Only condition");
    expect(resultsDataFolder(at("job=t"), one)).toBe("/data/Lab Gel Dextran/Only condition");
    expect(resultsDocumentName(at("job=o"), one, "/data/Lab Gel Dextran")).toBe("Lab Gel Dextran");
    expect(resultsDocumentName(at("job=t"), one, "/data/Lab Gel Dextran")).toBe("Lab Gel Dextran");
    // nothing to ask for a table opened on its own page, a command whose run is gone, or a run with no source
    expect(resultsDataFolder(at("job=o&tablePath=/runs/o/x.csv"), one)).toBeNull();
    expect(resultsDataFolder(at("job=t"), one.slice(1))).toBeNull();
    expect(resultsDataFolder(at("job=c"), jobs)).toBeNull();
  });
  it("says nothing while the run is unknown or nothing is open, so the shell keeps the dataset's name", () => {
    expect(resultsDocumentName(at("job=zzz"), jobs)).toBeNull();
    expect(resultsDocumentName(at(""), jobs)).toBeNull();
    expect(resultsDocumentName(at("job=a"), undefined)).toBeNull();
  });
});
