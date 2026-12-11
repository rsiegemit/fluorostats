import { refusalInWords } from "./refusal";

describe("a run's refusal in the app's words", () => {
  it("names a file in two conditions and what to do, without the option or its paths", () => {
    const raw = "Error: --conditions /tmp/run/conditions.json: /data/Extrusion/Gel 14D middle.oib is in both GelMA 14D and Hybrid 14D";
    expect(refusalInWords(raw)).toBe("Gel 14D middle.oib is in two conditions, GelMA 14D and Hybrid 14D. Leave one copy out in Experiment.");
  });
  it("says a file is no longer among those found", () => {
    expect(refusalInWords("--conditions /x/c.json: sub/s 1.tif is not one of the files found to measure")).toBe("s 1.tif is no longer among the stacks in the folder: it was moved, renamed or deleted. Fill the conditions again in Experiment.");
  });
  it("says a stack is outside its folder (a link to elsewhere)", () => {
    expect(refusalInWords("/data/A/s.oib is not a stack in /data/A")).toBe("s.oib is not a stack in A: it may be a link to a file in another folder. Copy the file into A, or leave it out.");
  });
  it("keeps any other message, without click's Error: and with file names for paths", () => {
    expect(refusalInWords("Error: could not read /very/long/path/to/stack 3.oib")).toBe("could not read stack 3.oib");
    expect(refusalInWords("Out of memory")).toBe("Out of memory");
    // Windows paths and names in any script
    expect(refusalInWords("C:\\Data\\Gel\\ثلاثة.tif is not a stack in C:\\Data\\Gel")).toMatch(/^ثلاثة\.tif is not a stack in Gel/);
  });
});
