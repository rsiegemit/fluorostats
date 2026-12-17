import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { errorInWords } from "@/features/jobs/jobModel";
import labelsJson from "@/test/catalogLabels.json";
import { CATALOG } from "@/test/catalog";
import { inInterfaceWords, takeSettingLabels, whereOf } from "./flagWords";

// Regression (r19 N4): flags were stripped in one place ("(, or each file's reading)", "with ,") and raw in another
describe("the command line's options in the interface's text", () => {
  it("rewords an option, never strips it to a bare bracket or comma", () => {
    const out = inInterfaceWords("Give the files a pixel size (--pixel-size-um, or each file's reading), name them with --conditions, or leave out (--leave-out).");
    expect(out).toBe("Give the files a pixel size (the pixel size for the run, or each file's reading), name them with the conditions in Experiment, or leave out (the Leave out button).");
    expect(out).not.toMatch(/\(\s*[,)]|with\s*,|--/);
  });
  it("says a raw column name by its label", () => {
    expect(inInterfaceWords("The measures in µm (voxel_size_um, total_length_um) are left out", ["voxel_size_um", "total_length_um"])).not.toMatch(/_um/);
  });
  // Regression (r25 N23): "--min-size" read "its setting", or stayed raw in Explore
  it("says the minimum object size by its name", () => expect(inInterfaceWords("with no threshold, opening or --min-size.")).toBe("with no threshold, opening or the minimum object size."));
  // Regression (r27 N29): the article of the text stood before the phrase's own ("set a smaller the minimum object size")
  it("drops its own article when the text has one before the option", () => {
    expect(inInterfaceWords("set a smaller --min-size.")).toBe("set a smaller minimum object size.");
    expect(inInterfaceWords("lower the --min-size, or its --foo, or a smaller --unknown")).toBe("lower the minimum object size, or its setting, or a smaller setting");
    expect(inInterfaceWords("a different condition, name each with --conditions (or try --condition-from)")).toBe("a different condition, name each with the conditions in Experiment (or try the condition rule in Experiment)");
  });
  // Regression (r31 synthetic N40): Explore's hint said "say so (its setting)", not which switch
  it("names the label-image switch as the interface does", () =>
    expect(inInterfaceWords("if it is one, say so (--channel-is-labels).")).toBe("if it is one, say so (the switch “The channel is a label image”)."));
  it("leaves a text with no option as it is", () => expect(inInterfaceWords("Nothing to say.")).toBe("Nothing to say."));
});

// Regression (design r1 H1): "--min-size-um3" stopped at its digit and read "its setting3" in the uncalibrated-data note
describe("an option with a digit in its name", () => {
  it("is said whole", () => {
    expect(inInterfaceWords("the background correction radius, --min-size-um3, the split distance")).toBe("the background correction radius, the minimum object size (volume), the split distance");
    expect(inInterfaceWords("a flat image's --min-size-um2.")).toBe("a flat image's the minimum object size (area).");
  });
});

type Entry = { id: string; params: { name: string; label: string; kind: string; flag: string | null }[] };
const entries = labelsJson as Entry[];
const analyses = entries.filter((e) => CATALOG.some((a) => a.id === e.id));
const commands = entries.filter((e) => !analyses.includes(e));
const flagsOf = (list: Entry[]) => [...new Set(list.flatMap((e) => e.params.flatMap((p) => (p.flag ? [p.flag] : []))))];

// Every option the command line has as a setting (the catalog's `flag`, pinned against the server by tests/test_gui_server.py) is said as
// its setting, never as "its setting" or with a part of its name left over
describe("every option an analysis's setting sets", () => {
  beforeAll(() => takeSettingLabels(analyses));
  afterAll(() => takeSettingLabels([]));
  it("knows the options", () => expect(flagsOf(analyses).length).toBeGreaterThan(40));
  it("says the options an engine message names that are no setting by where the interface asks", () => {
    expect(inInterfaceWords("(--leave-out), (--conditions), (--planes)")).toBe("(the Leave out button), (the conditions in Experiment), (the answer about the planes)");
  });
  it.each(flagsOf(analyses))("%s is said by its phrase or its label", (flag) => {
    const said = inInterfaceWords(`(${flag}) next`);
    expect(whereOf(flag)).not.toBe("its setting");
    expect(said).toBe(`(${whereOf(flag)}) next`);
    expect(said).not.toContain("--");
  });
  it("says a setting no phrase is written for by its label as the form shows it", () => {
    expect(inInterfaceWords("set --tile-grid to 5,5")).toBe("set “Tiles for coverage uniformity” to 5,5");
    expect(inInterfaceWords("raise --seed-h")).toBe("raise “Peak height”");
  });
});

// A command's refusal names its options by their labels too (jobModel.errorInWords)
describe("every option a command's setting sets", () => {
  it("knows the options", () => expect(flagsOf(commands).length).toBeGreaterThan(40));
  it.each(commands.flatMap((e) => e.params.filter((p) => p.flag).map((p) => [e.id, p.flag, p] as const)))("%s %s is said by its label", (_id, _flag, p) => {
    const said = errorInWords(`Error: invalid value for ${p.flag}`, [p]);
    expect(said).toContain(`“${p.label}”`);
    expect(said).not.toContain("--");
  });
});
