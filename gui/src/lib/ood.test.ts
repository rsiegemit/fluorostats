// Names, digits and depths from outside the datasets the app was built on: blanks named in other languages are
// asked about, never counted silently; digits of any script order a series; windows the user set are kept and said.
import type { Entry, Listing, Table } from "@/api/types";
import { blankQuestion } from "@/features/experiment/blankQuestion";
import { conditionsFromFolders } from "@/features/experiment/fill";
import { orderedSeries } from "@/features/commands/commandModel";
import { asciiDigits } from "@/features/commands/quantities";
import { isBlankName, looksLikeBlank, mayBeBlankName } from "@/features/library/libraryModel";
import { deepWindowNotes, fittedWindowsNote, windowReachWarnings, windowsSet, withDepthWindows } from "./aucWindows";

const e = (dir: string, name: string): Entry => ({ name, path: `${dir}/${name}`, kind: "volume", size: null, modified: 0, format: null, reader_missing: null });
const flat = (files: string[]): Listing => ({ path: "/d/Flat", parent: null, entries: files.map((n) => e("/d/Flat", n)) });
const base = (p: string) => p.split("/").pop();

describe("blanks named in other languages", () => {
  it("are taken when the words say so without doubt (空白, ブランク, 无荧光, 未染色)", () => {
    for (const n of ["空白.tif", "ゲル ブランク 1.tif", "明胶无荧光.tif", "未染色 2.tif"]) expect(isBlankName(`/x/${n}`), n).toBe(true);
    expect(isBlankName("/x/対照 1.tif")).toBe(false);
  });

  it("are only asked about when a word may mean something else (blanco is also white, leer also to read)", () => {
    for (const n of ["blanco.tif", "Gel vide 2.tif", "leer.tif", "vacío.tif", "bianco_1.tif", "leeg.tif"]) {
      expect(isBlankName(`/x/${n}`), n).toBe(false);
      expect(mayBeBlankName(`/x/${n}`), n).toBe(true);
      expect(looksLikeBlank(`/x/${n}`), n).toBe(true);
    }
    expect(mayBeBlankName("/x/Blancos de ensayo 1.tif")).toBe(false);
    // a fill keeps such a file a sample (its own condition beside a split), and Run asks about it whatever the analysis
    const out = conditionsFromFolders(flat(["A_1.tif", "A_2.tif", "B_1.tif", "B_2.tif", "blanco.tif"]), []);
    expect(out.draft.conditions.map((c) => [c.name, c.stacks.map((s) => base(s.path)), c.blanks])).toEqual([
      ["A", ["A_1.tif", "A_2.tif"], []],
      ["B", ["B_1.tif", "B_2.tif"], []],
      ["blanco", ["blanco.tif"], []],
    ]);
    const asked = blankQuestion([{ path: "/d/Flat/blanco.tif", condition: "blanco" }, { path: "/d/Flat/A_1.tif", condition: "A" }], false);
    expect(asked?.files).toEqual(["/d/Flat/blanco.tif"]);
  });
});

describe("digits of any script", () => {
  it("read as their values", () => {
    expect(asciiDigits("٤ h")).toBe("4 h");
    expect(asciiDigits("۱۲ h")).toBe("12 h");
    expect(asciiDigits("१० nM")).toBe("10 nM");
    expect(asciiDigits("１０ µM")).toBe("10 µM");
    expect(asciiDigits("Gel 7D")).toBe("Gel 7D");
  });

  it("order a series and split a folder by replicate", () => {
    expect(orderedSeries(["٢٤ h", "٤ h", "١٢ h"], null)).toEqual(["٤ h", "١٢ h", "٢٤ h"]);
    expect(orderedSeries(["１０ nM", "１ µM", "０ nM"], null)).toEqual(["０ nM", "１０ nM", "１ µM"]);
    expect(orderedSeries(["t=2h", "t=0", "t=1d", "t=30min"], null)).toEqual(["t=0", "t=30min", "t=2h", "t=1d"]); // a bare 0 is zero in any unit
    expect(orderedSeries(["P001", "P002", "P003", "P004"], null)).toBeNull(); // zero-padded: patient identifiers
    expect(orderedSeries(["Cond 1", "Cond 2", "Cond 3", "Cond 10"], null)).toBeNull(); // an index, not a quantity
    expect(orderedSeries(["pH 5", "pH 7", "pH 9"], null)).toEqual(["pH 5", "pH 7", "pH 9"]); // a word that names a quantity
    expect(orderedSeries(["1", "10", "2", "100"], null)).toEqual(["1", "2", "10", "100"]); // bare numbers
    const out = conditionsFromFolders(flat(["عينة أ ١.tif", "عينة أ ٢.tif", "عينة ب ١.tif", "عينة ب ٢.tif"]), []);
    expect(out.draft.conditions.map((c) => c.name)).toEqual(["عينة أ", "عينة ب"]);
  });
});

describe("AUC windows the user set", () => {
  const stacks = [
    { name: "A s1", depthUm: 92 },
    { name: "A s2", depthUm: 480 },
    { name: "B s1", depthUm: 144 },
  ];

  it("are kept, and a sentence names the stacks each reaches past", () => {
    expect(windowsSet({ auc_windows_um: [[0, 200]] })).toBe(true);
    expect(deepWindowNotes({ auc_windows_um: [[0, 100], [0, 200], "full"] }, stacks)).toEqual([
      "The 0–100 µm window reaches past 1 stack (A s1): its area covers only its own depth, so it is not comparable with deeper stacks.",
      "The 0–200 µm window reaches past 2 stacks (A s1, B s1): their area covers only their own depth, so it is not comparable with deeper stacks.",
      "The full-depth area spans 92–480 µm across stacks: each covers its own depth, so full-depth areas are compared only between stacks that reach one depth (within one z-step or 1 % of the deeper); a fixed window compares them all.",
    ]);
    expect(deepWindowNotes({ auc_windows_um: [[0, 50]] }, stacks)).toEqual([]);
    const many = Array.from({ length: 5 }, (_, i) => ({ name: `s${i}`, depthUm: 10 }));
    expect(deepWindowNotes({ auc_windows_um: [[0, 20]] }, many)[0]).toContain("5 stacks (s0, s1, s2 and 2 more)");
  });

  it("that a run's stacks did not reach are named in the run's header", () => {
    const table: Table = {
      columns: ["group", "stack", "window_covered_um_0_200um", "window_complete_0_200um", "window_complete_0_100um", "window_complete_full"],
      rows: [
        ["Gel A", "s1", 92, 0, 0, 1],
        ["Gel A", "s2", 200, 1, 1, 1],
        ["Gel B", "s1", 144, 0, 1, 1],
      ],
    } as unknown as Table;
    expect(windowReachWarnings(table)).toEqual([
      { summary: "The 0–200 µm window reaches past 2 stacks", detail: "Gel A s1 (to 92 µm), Gel B s1 (to 144 µm): their area covers only part of the window, so it is not comparable with deeper stacks." },
      { summary: "The 0–100 µm window reaches past 1 stack", detail: "Gel A s1: its area covers only part of the window, so it is not comparable with deeper stacks." },
    ]);
    expect(windowReachWarnings({ columns: ["group", "stack"], rows: [] } as unknown as Table)).toEqual([]);
  });

  it("say in Explore when the windows were fitted to the folder's shallowest stack, and that Experiment refits them", () => {
    const fitted = withDepthWindows({ auc_windows_um: [[0, 100], [0, 200], "full"] }, 144);
    expect(fittedWindowsNote([[0, 100], [0, 200], "full"], fitted, 144)).toBe(
      "The AUC windows (0–70 and 0–140 µm) fit the shallowest stack in this folder, 144 µm deep; Experiment fits them to the shallowest stack it runs on.",
    );
    // the catalog's windows as they are, or windows the user set: nothing to say
    expect(fittedWindowsNote([[0, 100]], { auc_windows_um: [[0, 100]] }, 480)).toBeNull();
    expect(fittedWindowsNote([[0, 100], [0, 200], "full"], { auc_windows_um: [[0, 50]] }, 144)).toBeNull();
    expect(fittedWindowsNote([[0, 100]], { auc_windows_um: [[0, 100]] }, null)).toBeNull();
  });

  it("warn when the full-depth area spans stacks of different depths, before and after the run", () => {
    const full = (depths: number[], step = 4.8) =>
      ({ columns: ["group", "stack", "role", "voxel_z_um", "window_covered_um_full"], rows: depths.map((d, i) => ["A", `s${i}`, "primary", step, d]) }) as unknown as Table;
    expect(windowReachWarnings(full([139, 475.2, 470]))).toEqual([
      {
        summary: "The full-depth area spans 139–475 µm across stacks",
        detail:
          "Each stack's full-depth area covers its own depth, and a deeper stack sums more: full-depth values are compared only between stacks that reach one depth (within one z-step or 1 % of the deeper), never across all conditions at once; compare a fixed window instead.",
      },
    ]);
    // one z-step apart (a slice more or less) is one depth, as the run's tests decide (depth_contrasts.same_depth)
    expect(windowReachWarnings(full([475.2, 480]))).toEqual([]);
    // two z-steps and over 1 % apart: the run refuses the full-depth comparison, so the warning says so first
    expect(windowReachWarnings(full([477.5, 480, 482.5], 2.5))[0]?.summary).toBe("The full-depth area spans 478–483 µm across stacks");
    // an extra field's depth is never compared
    const aux = full([475.2, 480]);
    expect(windowReachWarnings({ ...aux, rows: [...aux.rows, ["A", "x", "aux", 4.8, 200]] } as unknown as Table)).toEqual([]);
    expect(deepWindowNotes({ auc_windows_um: ["full"] }, [477.5, 480, 482.5].map((d, i) => ({ name: `s${i}`, depthUm: d, zStepUm: 2.5 })))).toHaveLength(1);
    expect(deepWindowNotes({ auc_windows_um: ["full"] }, [475.2, 480].map((d, i) => ({ name: `s${i}`, depthUm: d, zStepUm: 4.8 })))).toEqual([]);
    const stacks = [
      { name: "A s1", depthUm: 139 },
      { name: "B s1", depthUm: 475.2 },
    ];
    expect(deepWindowNotes({ auc_windows_um: [[0, 100], "full"] }, stacks)).toEqual([
      "The full-depth area spans 139–475 µm across stacks: each covers its own depth, so full-depth areas are compared only between stacks that reach one depth (within one z-step or 1 % of the deeper); a fixed window compares them all.",
    ]);
    expect(deepWindowNotes({ auc_windows_um: [[0, 100]] }, stacks)).toEqual([]);
  });
});
