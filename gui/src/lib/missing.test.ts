import { describe, expect, it } from "vitest";
import { ApiError } from "@/api/client";
import { failureText, isMissing, lastSeen, missingText, withNames } from "./missing";

describe("missing files in words", () => {
  it("names a missing file by its stem and the two folders it was last seen in", () => {
    expect(missingText("/Users/me/Lab Gel Dextran/Gels/Treated/t1.tif")).toBe("t1 is missing (last seen in Gels › Treated)");
    expect(missingText("C:\\data\\Gels\\t1.ome.tif")).toBe("t1 is missing (last seen in data › Gels)");
    expect(missingText("/t1.tif")).toBe("t1 is missing");
    expect(lastSeen("/a/b/c/d.tif")).toBe("b › c");
  });

  it("says the paths in a server message by their names, a known one with spaces exactly", () => {
    const known = "/Users/me/Lab Gel Dextran/t1.tif";
    expect(withNames(`cannot read ${known}: bad header`, [known])).toBe("cannot read t1.tif: bad header");
    expect(withNames("/tmp/x/blank.tif does not exist")).toBe("blank.tif does not exist");
    expect(withNames("channel 2 is out of range")).toBe("channel 2 is out of range");
  });

  it("tells a missing file or folder from any other failure", () => {
    expect(isMissing(new ApiError(404, "/d/Gels does not exist"))).toBe(true);
    expect(isMissing(new ApiError(422, "x"))).toBe(false);
    expect(isMissing(new Error("x"))).toBe(false);
    expect(failureText(new ApiError(404, "/d/Gels/Treated does not exist"), "/d/Gels/Treated")).toBe("Treated is missing (last seen in d › Gels)");
    expect(failureText(new ApiError(404, "/d/Gels/a.tif is not a folder"), "/d/Gels/a.tif")).toBe("a.tif is not a folder");
    expect(failureText(new ApiError(500, "boom"), null)).toBe("boom");
  });
});
