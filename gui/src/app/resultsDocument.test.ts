import type { Job } from "@/api/types";
import { resultsDocumentName } from "./resultsDocument";

const job = (id: string, kind: string, source: string | null, label = `Run ${id}`) => ({ id, kind, source, label }) as unknown as Job;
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
  it("says nothing while the run is unknown or nothing is open, so the shell keeps the dataset's name", () => {
    expect(resultsDocumentName(at("job=zzz"), jobs)).toBeNull();
    expect(resultsDocumentName(at(""), jobs)).toBeNull();
    expect(resultsDocumentName(at("job=a"), undefined)).toBeNull();
  });
});
