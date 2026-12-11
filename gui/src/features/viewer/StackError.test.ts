import { describe, expect, it } from "vitest";
import { ApiError } from "@/api/client";
import { stackFailure } from "./StackError";

describe("stackFailure", () => {
  const path = "/data/Set A/Ctrl/stack 1.oib";

  it("says what to allow when the system refused the file, with no error number", () => {
    const refused = stackFailure(path, new ApiError(403, "cannot read stack 1.oib: the system did not let FluoroStats read it", [], "permission"));
    expect(refused.title).toBe("Allow FluoroStats to read stack 1.oib");
    expect(refused.message).not.toMatch(/Errno|supported microscope format/);
  });

  it("blames the install, not the file, when a part of it is missing", () => {
    const message = "cannot read stack 1.oib: this copy of FluoroStats lacks a part it needs to read this file. Install FluoroStats again; if that does not help, report it";
    const missing = stackFailure(path, new ApiError(422, message, [], "missing-part"));
    expect(missing.title).toBe("stack 1.oib could not be read");
    expect(missing.message).toBe("This copy of FluoroStats lacks a part it needs to read this file. Install FluoroStats again; if that does not help, report it.");
  });

  it("gives the reader's reason, paths by name, for any other failure", () => {
    const other = stackFailure(path, new ApiError(422, `cannot read stack 1.oib: ${path}: not a TIFF file`));
    // the title names the file: the reason is said once, without "cannot read" again
    expect(other.message).toBe("Not a TIFF file. Check that it is a supported microscope format and has finished copying.");
    expect(other.settings).toBeNull();
  });

  it("says what to copy for an .oif without its data folder, as the server says it", () => {
    const said = "cannot read a.oif: its data folder “a.oif.files” is missing beside it; copy the .oif file together with that folder from the microscope";
    const oif = stackFailure("/d/a.oif", new ApiError(422, said));
    expect(oif.title).toBe("a.oif could not be read");
    expect(oif.message).toBe("Its data folder “a.oif.files” is missing beside it; copy the .oif file together with that folder from the microscope.");
  });
});
