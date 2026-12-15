import { describe, expect, it } from "vitest";
import { inInterfaceWords } from "./flagWords";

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
