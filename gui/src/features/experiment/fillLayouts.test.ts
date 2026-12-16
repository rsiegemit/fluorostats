// Datasets laid out in ways the folders alone do not say: the condition at a middle folder level, and a sample sheet.
import type { Entry, Listing, Table } from "@/api/types";
import { conditionsFromFolders } from "./fill";
import { guessConditionLevel, levelNames } from "./fillLevels";
import { fillChoices } from "./fillOptions";
import { conditionsFromSheet, readSheet, sheetsIn } from "./sampleSheet";

const e = (dir: string, name: string, kind: Entry["kind"] = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
const folder = (path: string, folders: string[], files: string[] = []): Listing => ({ path, parent: null, entries: [...folders.map((f) => e(path, f, "folder")), ...files.map((f) => e(path, f))] });
const base = (p: string) => p.split("/").pop();

/** replicate N / condition / date / field_01.tif, every file named alike. */
function repCondDate() {
  const R = "/d/Study";
  const reps = ["replicate 1", "replicate 2"];
  const conds = ["Drug X", "Vehicle"];
  const dates = ["2024-01-15", "2024-02-20"];
  const subs: Listing[] = [];
  for (const r of reps) {
    subs.push(folder(`${R}/${r}`, conds));
    for (const c of conds) {
      subs.push(folder(`${R}/${r}/${c}`, dates));
      for (const d of dates) subs.push(folder(`${R}/${r}/${c}/${d}`, [], ["field_01.tif"]));
    }
  }
  return { root: folder(R, reps), subs };
}

describe("the folder level that names the conditions", () => {
  it("is guessed when one level reads like treatments and the others like replicates or dates", () => {
    expect(guessConditionLevel([["replicate 1", "Drug X", "2024-01-15"], ["replicate 2", "Vehicle", "2024-02-20"]])).toBe(1);
    expect(guessConditionLevel([["rep_1", "WT"], ["rep_2", "KO"]])).toBe(1);
    expect(guessConditionLevel([["Control", "day 1"], ["Treated", "day 7"]])).toBeNull(); // two levels could
    expect(guessConditionLevel([["batch A", "Control"], ["batch B", "Treated"]])).toBeNull();
    expect(guessConditionLevel([["A", "x"], ["B"]])).toBeNull(); // uneven depth
    expect(guessConditionLevel([["A"], ["B"]])).toBeNull();
    expect(levelNames([["b", "2"], ["a", "10"]])).toEqual([["a", "b"], ["10", "2"].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))]);
  });

  it("makes the conditions, the other levels labelling the stacks, and the other levels stay a click away", () => {
    const { root, subs } = repCondDate();
    const out = conditionsFromFolders(root, subs);
    expect(out.draft.conditions.map((c) => [c.name, c.stacks.map((s) => s.label)])).toEqual([
      // named as the control: first
      ["Vehicle", ["replicate 1 2024-01-15 field_01", "replicate 1 2024-02-20 field_01", "replicate 2 2024-01-15 field_01", "replicate 2 2024-02-20 field_01"]],
      ["Drug X", ["replicate 1 2024-01-15 field_01", "replicate 1 2024-02-20 field_01", "replicate 2 2024-01-15 field_01", "replicate 2 2024-02-20 field_01"]],
    ]);
    expect(out.nested).toBe("level-1");
    expect(out.notes).toEqual(["The folders like “Drug X” name the conditions, the other levels reading like replicates or dates; the folders like “replicate 1” and “2024-01-15” label their stacks."]);
    const choices = fillChoices({ folder: root.path, mode: out.nested!, levels: out.levels! }).map((c) => c.mode);
    expect(choices).toEqual(["split", "level-2"]);
    // chosen: the dates name the conditions
    expect(conditionsFromFolders(root, subs, "level-2").draft.conditions.map((c) => c.name)).toEqual(["2024-01-15", "2024-02-20"]);
    // each deepest folder, as before
    expect(conditionsFromFolders(root, subs, "split").draft.conditions).toHaveLength(8);
  });

  it("is never guessed where two levels could name conditions: the deepest folders stay the conditions", () => {
    const N = "/d/nested";
    const subs = ["Control", "Treated"].flatMap((c) => [folder(`${N}/${c}`, ["day 1", "day 7"]), ...["day 1", "day 7"].map((d) => folder(`${N}/${c}/${d}`, [], ["s1.tif", "s2.tif"]))]);
    const out = conditionsFromFolders(folder(N, ["Control", "Treated"]), subs);
    expect(out.draft.conditions.map((c) => c.name)).toEqual(["Control › day 1", "Control › day 7", "Treated › day 1", "Treated › day 7"]);
    expect(fillChoices({ folder: N, mode: out.nested!, levels: out.levels! }).map((c) => c.label)).toEqual([
      "Make one condition of each first folder instead",
      "Name the conditions by the folders like “day 1”",
    ]);
  });
});

describe("a sample sheet", () => {
  const D = "/d/Sheet";
  const stacks = Array.from({ length: 6 }, (_, i) => `${D}/img00${i + 1}.ome.tif`);
  const table = (columns: string[], rows: unknown[][]): Table => ({ columns, rows, truncated: false, total: rows.length }) as unknown as Table;
  const sheet = table(
    ["file", "condition", "replicate"],
    [
      ["img001.ome.tif", "Scramble siRNA", 1],
      ["img002.ome.tif", "siRNA #1", 1],
      ["img003", "siRNA #2", 1],
      ["img004.ome.tif", "Scramble siRNA", 2],
      ["img005.ome.tif", "siRNA #1", 2],
      ["img007.ome.tif", "siRNA #2", 2],
    ],
  );

  it("is a table file beside the stacks", () => {
    expect(sheetsIn({ path: D, parent: null, entries: [e(D, "samples.csv", "other"), e(D, "plate.xlsx", "other"), e(D, "notes.txt", "other"), e(D, "a.tif")] })).toEqual([`${D}/samples.csv`, `${D}/plate.xlsx`]);
  });

  it("names the stacks' conditions by its file and condition columns", () => {
    const reading = readSheet(sheet, stacks)!;
    expect([reading.fileColumn, reading.conditionColumn, reading.conditions.size]).toEqual(["file", "condition", 5]);
    const out = conditionsFromSheet(D, stacks, reading, "samples.csv", false);
    expect(out.draft.conditions.map((c) => [c.name, c.stacks.map((s) => base(s.path))])).toEqual([
      ["Scramble siRNA", ["img001.ome.tif", "img004.ome.tif"]],
      ["siRNA #1", ["img002.ome.tif", "img005.ome.tif"]],
      ["siRNA #2", ["img003.ome.tif"]],
    ]);
    expect(out.notes).toEqual(["The conditions are those samples.csv names, in its column “condition”.", "img006.ome.tif is not in samples.csv, so it was left out."]);
    expect(fillChoices({ folder: D, mode: "sheet", sheet: "samples.csv" }).map((c) => c.mode)).toEqual(["split"]);
    expect(fillChoices({ folder: D, mode: "split", sheet: "samples.csv" }).map((c) => c.mode)).toEqual(["group", "sheet"]);
  });

  it("finds the condition column without its usual header, and takes a blank row's stacks as blanks only when the analysis uses them", () => {
    const plain = table(["Image", "Treatment arm"], [["img001.ome.tif", "A"], ["img002.ome.tif", "A"], ["img003.ome.tif", "B"], ["img004.ome.tif", "B"], ["img005.ome.tif", "blank"], ["img006.ome.tif", "blank"]]);
    const reading = readSheet(plain, stacks)!;
    expect(reading.conditionColumn).toBe("Treatment arm");
    expect(conditionsFromSheet(D, stacks, reading, "s.csv", true).draft.conditions.map((c) => [c.name, c.blanks.map(base)])).toEqual([
      ["A", ["img005.ome.tif", "img006.ome.tif"]],
      ["B", ["img005.ome.tif", "img006.ome.tif"]],
    ]);
    expect(conditionsFromSheet(D, stacks, reading, "s.csv", false).draft.conditions.map((c) => c.name)).toEqual(["A", "B", "blank"]);
  });

  it("is not offered when it names too few stacks or no column reads like conditions", () => {
    expect(readSheet(table(["file", "condition"], [["other.tif", "A"], ["x.tif", "B"]]), stacks)).toBeNull();
    expect(readSheet(table(["file", "area"], stacks.map((p, i) => [base(p), i * 1.5])), stacks)).toBeNull();
    expect(readSheet(table(["file", "id"], stacks.map((p, i) => [base(p), `s${i}`])), stacks)).toBeNull(); // every name once: no conditions
  });
});
