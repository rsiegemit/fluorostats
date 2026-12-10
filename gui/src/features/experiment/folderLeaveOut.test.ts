import { beforeEach, describe, expect, it } from "vitest";
import { withoutLeftOut } from "@/lib/record";
import { useFolderLeaveOut } from "./folderLeaveOut";

const st = () => useFolderLeaveOut.getState();

describe("files left out of a folder analysis", () => {
  beforeEach(() => useFolderLeaveOut.setState({ byFolder: {}, undo: null }));

  it("are kept per folder, each once, with an Undo for the last ones", () => {
    st().leaveOut("/d", ["/d/A/bad.oib"]);
    st().leaveOut("/d", ["/d/A/bad.oib"]); // again: nothing new, the Undo stays the first
    expect(st().byFolder["/d"]).toEqual(["/d/A/bad.oib"]);
    expect(st().undo).toEqual({ folder: "/d", paths: ["/d/A/bad.oib"], text: "bad.oib left out" });
    st().leaveOut("/d", ["/d/B/x.oib", "/d/B/y.oib"]);
    expect(st().undo?.text).toBe("2 files left out");
    st().restore();
    expect(st().byFolder["/d"]).toEqual(["/d/A/bad.oib"]);
    expect(st().undo).toBeNull();
    st().restore(); // nothing to undo
    st().restore("/d", ["/d/A/bad.oib"]); // put back by name
    expect(st().byFolder["/d"]).toEqual([]);
    st().leaveOut("/e", ["/e/z.tif"]);
    st().dismiss();
    expect(st().undo).toBeNull();
    expect(st().byFolder["/e"]).toEqual(["/e/z.tif"]);
  });

  it("are never said to be blanks in the run's record, though --leave-out records them so", () => {
    const config = { tool: "quant3d", blanks_left_out: ["/real/GelMA 1D/bad.oib", "/real/GelMA 1D/blank.oib", 3] };
    expect(withoutLeftOut(config, ["/link/GelMA 1D/bad.oib"])).toEqual({ ...config, blanks_left_out: ["/real/GelMA 1D/blank.oib", 3] });
    expect(withoutLeftOut(config, [])).toBe(config);
    expect(withoutLeftOut(null, ["/x"])).toBeNull();
    expect(withoutLeftOut({ tool: "quant3d" }, ["/x"])).toEqual({ tool: "quant3d" });
  });
});
