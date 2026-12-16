// r15 desktop L15: the files without a pixel size are counted alike before the run and after it, the blanks named apart
// ("6 files and 2 blanks"), never 6 in the question and 8 in the run's header.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CalibrationQuestion, uncalibratedBlanks } from "@/features/experiment/ImagingQuestions";
import type { StackHeader } from "@/api/types";
import { dataNoteSentences, dataNoteWarnings, recordNoteLines } from "./dataNotes";

const bare = (file: string) => ({ code: "uncalibrated", text: `${file}: no z/y/x calibration found in the file; assuming 1.0 µm per pixel.` });
const samples = ["A/s1.tif", "A/s2.tif", "A/s3.tif", "B/s1.tif", "B/s2.tif", "B/s3.tif"];
const run = {
  notes: [...samples, "A/blank.tif", "B/blank.tif"].map(bare),
  files_read: { stacks: samples.map((f) => `/d/${f}`), backgrounds: ["/d/A/blank.tif", "/d/B/blank.tif"] },
};

describe("files without a pixel size", () => {
  it("are counted with the blanks apart in the run's header, record and Methods", () => {
    expect(dataNoteWarnings(run)[0]!.summary).toBe("6 files and 2 blanks with no pixel size or z-step: lengths, depths, areas, volumes and densities are in pixels and slices");
    expect(recordNoteLines(run)[0]).toMatch(/^6 files and 2 blanks with no pixel size/);
    expect(dataNoteSentences(run)[0]).toMatch(/^Six files and two blanks recorded no pixel size or z-step; their /);
    // a run without blanks says files, as before
    const plain = { notes: samples.map(bare), files_read: { stacks: samples.map((f) => `/d/${f}`) } };
    expect(dataNoteWarnings(plain)[0]!.summary).toMatch(/^6 files with no pixel size/);
  });

  it("count the blanks apart in every note on files, the planes said nowhere too", () => {
    const unsaid = (f: string) => ({ code: "planes_unsaid", text: `${f}: the file does not say whether its 3 planes are z-slices or channels; they are read as z-slices of one stack (nothing said otherwise).` });
    const planes = { notes: [...samples, "A/blank.tif"].map(unsaid), files_read: run.files_read };
    expect(dataNoteWarnings(planes)[0]!.summary).toBe("6 files and 1 blank not saying whether their planes are z-slices or channels: read as z-slices");
    expect(dataNoteSentences(planes)[0]).toMatch(/^Six files and one blank did not say whether their planes/);
  });

  it("are counted alike in the question before the run", () => {
    render(<CalibrationQuestion n={6} blanks={2} z onGive={() => {}} onPixels={() => {}} />);
    expect(screen.getByText(/^6 files and 2 blanks are without a pixel size or z-step/)).toBeInTheDocument();
    // in the units the summary and the record say (r37 app-real N4): slices too when the z-step is missing
    expect(screen.getByText(/lengths, depths, areas, volumes and densities would be in pixels and slices, not µm/)).toBeInTheDocument();
  });

  it("say pixels alone when only the pixel size is missing, as the record does", () => {
    render(<CalibrationQuestion n={2} z={false} onGive={() => {}} onPixels={() => {}} />);
    expect(screen.getByText(/^2 files are without a pixel size: lengths, areas and densities would be in pixels, not µm/)).toBeInTheDocument();
  });

  it("count the blanks whose headers record no pixel size", () => {
    const header = (path: string, calibrated: boolean): StackHeader =>
      ({ path, state: "read", reason: "", imaging: { shape: [1, 5, 8, 8], voxel_um: [1, 1, 1], calibrated, channels: [], constant: null } }) as StackHeader;
    const headers = new Map([["/d/A/blank.tif", header("/d/A/blank.tif", false)], ["/d/B/blank.tif", header("/d/B/blank.tif", true)]]);
    expect(uncalibratedBlanks(["/d/A/blank.tif", "/d/B/blank.tif", "/d/C/blank.tif"], headers)).toBe(1);
  });
});
