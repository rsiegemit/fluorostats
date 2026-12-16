import { describe, expect, it } from "vitest";
import type { Entry, FileFormat } from "@/api/types";
import { breadcrumbs, filterEntries, foldCrumbs, formatsText, holdsTablesOnly, isWorkFile, leftOutCopies, nameEnds, readerHint, recallFolder, rememberFolder, showsTables, sortEntries, stackFacts } from "./libraryModel";
import { isBlankName, isLoneControl, looksLikeBlank, namesControl, naturalCompare } from "@/lib/names";
import { rootOf } from "@/lib/format";

const entry = (name: string, kind: Entry["kind"] = "volume"): Entry => ({
  name,
  path: `/data/${name}`,
  kind,
  size: kind === "folder" ? null : 10,
  modified: 0,
  format: null,
  reader_missing: null,
});

describe("sortEntries", () => {
  it("puts folders and runs first, then natural order", () => {
    const out = sortEntries([entry("dextran 10.oib"), entry("b", "folder"), entry("dextran 1_2.oib"), entry("dextran 2.oib"), entry("dextran 1.oib"), entry("run", "run"), entry("A", "folder")]);
    expect(out.map((e) => e.name)).toEqual(["A", "b", "run", "dextran 1.oib", "dextran 1_2.oib", "dextran 2.oib", "dextran 10.oib"]);
  });
  it("lists a folder's tables above its figures, which are drawn from them", () => {
    const out = sortEntries([entry("a_plot.png", "image"), entry("z_results.csv", "other"), entry("figs", "folder"), entry("b.tsv", "other")]);
    expect(out.map((e) => e.name)).toEqual(["figs", "b.tsv", "z_results.csv", "a_plot.png"]);
  });
});

describe("showsTables", () => {
  it("lists the tables of a folder of results, with its figures, notes and vector figures beside them", () => {
    const files = [entry("r.csv", "other"), entry("r.png", "image"), entry("r.svg", "other"), entry("README.md", "other")];
    expect(showsTables(files, false)).toBe(true);
    // a downloads folder of archives and stacks keeps its CSVs back
    expect(showsTables([entry("r.csv", "other"), entry("setup.zip", "other")], false)).toBe(false);
    expect(showsTables([entry("r.csv", "other"), entry("s.oib")], false)).toBe(false);
  });
});

describe("naturalCompare", () => {
  it("orders decimals, numbers and prefixes the way a lab reads them", () => {
    const sorted = ["Glass", "Agar 1.5%", "Agar 10%", "Agar 1%", "Agar 0.5%"].sort(naturalCompare);
    expect(sorted).toEqual(["Agar 0.5%", "Agar 1%", "Agar 1.5%", "Agar 10%", "Glass"]);
    expect(["dextran 1_2", "dextran 10", "dextran 2", "Dextran 1"].sort(naturalCompare)).toEqual(["Dextran 1", "dextran 1_2", "dextran 2", "dextran 10"]);
    // a decimal comma is a decimal point, an underscore a space (r15 quant walk S15)
    expect(["dose 0,5µM", "Dose_1uM", "dose 0.1 µM"].sort(naturalCompare)).toEqual(["dose 0.1 µM", "dose 0,5µM", "Dose_1uM"]);
  });

  it("reads Greek letters' names in the alphabet's order, as a run orders them (r14 ood L6)", () => {
    expect(["Epsilon", "Gamma", "Alpha", "Delta", "Beta"].sort(naturalCompare)).toEqual(["Alpha", "Beta", "Gamma", "Delta", "Epsilon"]);
    expect(["gamma 2", "beta 10", "beta 2"].sort(naturalCompare)).toEqual(["beta 2", "beta 10", "gamma 2"]);
    // a name inside a word, or an abbreviation in capitals, is no letter
    expect(["Alphabet", "Beta"].sort(naturalCompare)).toEqual(["Alphabet", "Beta"]);
    expect(["PI", "Calcein"].sort(naturalCompare)).toEqual(["Calcein", "PI"]);
  });
});

describe("filterEntries", () => {
  it("keeps entries containing every word, case-insensitively", () => {
    const es = [entry("Dextran 1.oib"), entry("control.oib"), entry("dextran 2_2.oib")];
    expect(filterEntries(es, "DEX 2").map((e) => e.name)).toEqual(["dextran 2_2.oib"]);
    expect(filterEntries(es, "  ")).toHaveLength(3);
  });
});

describe("breadcrumbs", () => {
  it("starts at the root's own name", () => {
    expect(breadcrumbs("/Users/me/Downloads/Exp/Glass", "/Users/me/Downloads")).toEqual([
      { name: "Downloads", path: "/Users/me/Downloads" },
      { name: "Exp", path: "/Users/me/Downloads/Exp" },
      { name: "Glass", path: "/Users/me/Downloads/Exp/Glass" },
    ]);
  });
  it("shows just the root at the root", () => {
    expect(breadcrumbs("/data/", "/data")).toEqual([{ name: "data", path: "/data" }]);
  });
});

describe("foldCrumbs (r38 app-real F5)", () => {
  const trail = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `f${i}`, path: `/f${i}` }));
  it("keeps a trail of three or fewer whole", () => {
    expect(foldCrumbs(trail(3))).toEqual({ head: trail(3), hidden: [], tail: [] });
    expect(foldCrumbs([])).toEqual({ head: [], hidden: [], tail: [] });
  });
  it("folds the middle of a longer one, keeping its first and its last two", () => {
    const { head, hidden, tail } = foldCrumbs(trail(6));
    expect([head.map((c) => c.name), hidden.map((c) => c.name), tail.map((c) => c.name)]).toEqual([["f0"], ["f1", "f2", "f3"], ["f4", "f5"]]);
    expect(foldCrumbs(trail(4)).hidden.map((c) => c.name)).toEqual(["f1"]);
  });
});

describe("rootOf", () => {
  it("finds the longest containing root and not a sibling prefix", () => {
    expect(rootOf("/a/b/c", ["/a", "/a/b"])).toBe("/a/b");
    expect(rootOf("/ab/c", ["/a"])).toBeNull();
  });
});

const formats: FileFormat[] = [
  { name: "TIFF / OME-TIFF", extensions: [".tif", ".tiff"], reader: null, extra: null, install: null, reader_missing: false },
  { name: "Olympus FluoView (OIB)", extensions: [".oib"], reader: "oiffile", extra: "olympus", install: "uv pip install oiffile", reader_missing: true },
];

describe("readerHint", () => {
  it("names the entry's format, its missing package and the server's install command", () => {
    const entry = { format: "Olympus FluoView (OIB)", reader_missing: "oiffile" };
    expect(readerHint(entry, formats)).toMatch(/^Olympus FluoView \(OIB\) files need the oiffile package\. Install it with "uv pip install oiffile"/);
    expect(readerHint(entry)).toMatch(/oiffile package\. Install it in the Python/);
  });
});

describe("formatsText", () => {
  it("lists the extensions the server reads", () => {
    expect(formatsText(formats)).toBe(".tif, .tiff or .oib files.");
    expect(formatsText(undefined)).toMatch(/formats it supports/);
  });
});

describe("remembered folder", () => {
  it("round-trips and survives storage that throws", () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    rememberFolder("/data/x", s);
    expect(recallFolder(s)).toBe("/data/x");
    const broken = {
      getItem: (): string | null => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => rememberFolder("/y", broken)).not.toThrow();
    expect(recallFolder(broken)).toBeNull();
  });
});

describe("isBlankName", () => {
  it("recognises names that say a stack holds no dye, as whole words in any script", () => {
    for (const n of ["Blank 2.tif", "no fluo.oib", "nofluo.czi", "no-fluo.lif", "no_fluo.tif", "NoFluorophore.tif", "Gel  no fluoro (3).oib", "1 no fluo2 30st.oib", "unstained.tif", "no dye.tif", "dye-free.tif", "background.tif", "autofluorescence.tif", "Gel_blank.tif", "blank_1.tif", "Gélatine blank.tif"])
      expect(isBlankName(`/x/${n}`), n).toBe(true);
    for (const n of ["sample 1.oib", "control.oib", "Control 1.tif", "ctrl-01.tif", "uncontrolled.tif", "Controlled release 1.tif", "blanket.tif", "nonfluorescent bead.tif", "对照.tif"])
      expect(isBlankName(`/x/${n}`), n).toBe(false);
  });

  it("tells a control group's stacks from a file named just control, which may be a blank", () => {
    expect(["control.oib", "Control 1.tif", "pH-control.tif", "neg ctrl.tif", "ctrl.tif"].map((n) => namesControl(`/x/${n}`))).toEqual([true, true, true, true, true]);
    expect(["uncontrolled.tif", "Controlled release 1.tif", "controls_x.tif"].map((n) => namesControl(`/x/${n}`))).toEqual([false, false, false]);
    expect(["control.oib", "Ctrl.tif", "Control 1.tif", "neg ctrl.tif"].map((n) => isLoneControl(`/x/${n}`))).toEqual([true, true, false, false]);
    expect(["control.oib", "no fluo.oib", "Control 1.tif", "sample.tif"].map((n) => looksLikeBlank(`/x/${n}`))).toEqual([true, true, false, false]);
  });
});

describe("isWorkFile", () => {
  const e = (name: string, kind: Entry["kind"]) => ({ name, path: `/d/${name}`, kind }) as Entry;
  it("lists stacks, folders, runs and a run's tables, and keeps slides and movies back", () => {
    expect([e("a.oib", "volume"), e("A", "folder"), e("t.CSV", "other"), e("r", "run")].every((x) => isWorkFile(x, true))).toBe(true);
    expect([e("talk.pptx", "other"), e("film.mp4", "other"), e("paper.pdf", "other")].some((x) => isWorkFile(x, true))).toBe(false);
  });

  it("keeps back CSV files outside a run, such as a downloads folder's credentials", () => {
    expect(isWorkFile(e("credentials.csv", "other"), false)).toBe(false);
    expect(isWorkFile(e("a.oib", "volume"), false)).toBe(true);
  });
});

describe("a stack row's facts", () => {
  const imaging = (c: number, z: number, t?: number) => ({ shape: [c, z, 64, 64] as [number, number, number, number], voxel_um: [1, 1, 1] as [number, number, number], calibrated: true, channels: [], constant: null, ...(t ? { time_points: t } : {}) });
  const when = Date.UTC(2026, 2, 3, 12) / 1000;

  it("are its channels, planes and date, from its header", () => {
    expect(stackFacts(imaging(2, 41), when)).toBe("2 ch · 41 Z · 3 Mar 2026");
    // a single plane has no Z to count; a time-lapse its time points
    expect(stackFacts(imaging(1, 1), when)).toBe("1 ch · 3 Mar 2026");
    expect(stackFacts(imaging(3, 12, 20), when)).toBe("3 ch · 12 Z · 20 T · 3 Mar 2026");
  });

  it("are its date alone until its header is read, and nothing when no date was listed", () => {
    expect(stackFacts(null, when)).toBe("3 Mar 2026");
    expect(stackFacts(null, 0)).toBe("");
  });
});

describe("a name cut in its middle", () => {
  it("keeps its end whole, so names that differ only there stay apart", () => {
    expect(nameEnds("final_with_lumen_A.csv")).toEqual(["final_with_", "lumen_A.csv"]);
    expect(nameEnds("short.csv")).toEqual(["short.csv", ""]);
    // the word that tells two names apart is kept whole with their shared end, and every space stays
    expect(nameEnds("Lab Gel Dextran deep2 (1).oib")).toEqual(["Lab Gel Dextran ", "deep2 (1).oib"]);
    expect(nameEnds("Sample 1 day (1).oib")).toEqual(["Sample ", "1 day (1).oib"]);
    // one long word: its last characters
    expect(nameEnds("abcdefghijklmnopqrstuvwxyz.tif")).toEqual(["abcdefghijklmnopqrstuvw", "xyz.tif"]);
  });
});

describe("copies left out of a folder's stacks", () => {
  it("names each copy and the stack measured instead, so none is left out silently", () => {
    const raw = entry("sample 1.tif");
    const copy = { ...entry("sample 1.png", "image"), derived: true };
    const lone = { ...entry("other.jpg", "image"), derived: true };
    // a render named after a stack is said to be taken for its preview, never "a copy" (r14 walk-4 G1)
    const render = { ...entry("sample 2 merge.png", "image"), derived: true, derived_from: "sample 2.tif" };
    expect(leftOutCopies([raw, copy, lone, entry("sample 2.tif"), render])).toEqual([
      { path: "/data/sample 1.png", why: "named as sample 1.tif in another format, which is measured instead" }, // never "a copy": its pixels may differ (r15 walk G-2)
      { path: "/data/other.jpg", why: "taken for a preview of a stack beside it, which is measured instead" },
      { path: "/data/sample 2 merge.png", why: "taken by its name for a preview of sample 2.tif, which is measured instead" },
    ]);
    expect(leftOutCopies([raw])).toEqual([]);
  });
});

describe("a folder that holds tables", () => {
  it("is one with a table and no stack", () => {
    expect(holdsTablesOnly([entry("a.csv", "other"), entry("notes.txt", "other")])).toBe(true);
    expect(holdsTablesOnly([entry("a.csv", "other"), entry("s.tif", "volume")])).toBe(false);
    expect(holdsTablesOnly([entry("Sub", "folder"), entry("a.csv", "other")])).toBe(false);
    expect(holdsTablesOnly([])).toBe(false);
  });
});
