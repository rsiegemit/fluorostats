// The words that mark a blank are the package's src/fluorostats/blank_words.json, read here and nowhere else (gen-gui Must 2).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankQuestion } from "@/features/experiment/blankQuestion";
import { materialWords } from "./blankMatch";
import { isBlankName, looksLikeBlank, mayBeBlankName } from "./names";

describe("a blank by its file name, in the package's words", () => {
  it("takes a name that says no dye plainly as a blank", () => {
    for (const name of ["blank 2.tif", "Glass no fluoro (3).oib", "unstained.tif", "no_dye.tif", "dye-free 1.tif", "Gel minus stain 2.tif", "空白 1.tif"]) {
      expect([name, isBlankName(name)]).toEqual([name, true]);
    }
  });

  // r16 app F1: a depth run measured these no-dye stacks as samples, asking nothing
  it("takes the no-dye words of other languages as blanks", () => {
    for (const name of ["ohne Farbstoff 1.tif", "sans colorant 2.tif", "senza colorante 1.tif", "sin colorante 3.tif", "sin tinción 1.tif", "sem corante 1.tif"]) {
      expect([name, isBlankName(name)]).toEqual([name, true]);
    }
  });

  it("asks about a name that may say blank, and never takes it for one", () => {
    // a blank word joined to another, a dye's name left out, a negative control's short name
    for (const name of ["Blank-slate gel 3.tif", "no-FITC 1.tif", "no TRITC 1.tif", "NC_1.tif", "neg ctrl 1.tif", "minus PI 2.tif", "blanco 1.tif"]) {
      expect([name, isBlankName(name), mayBeBlankName(name), looksLikeBlank(name)]).toEqual([name, false, true, true]);
    }
  });

  it("leaves names that only contain the letters alone", () => {
    for (const name of ["Gel A 1.tif", "PNC 2.tif", "uncontrolled 1.tif", "Nocodazole 1.tif", "Blankenship 1.tif", "Semaphorin 1.tif", "Sinusoid 2.tif"]) {
      expect([name, looksLikeBlank(name)]).toEqual([name, false]);
    }
  });

  it("asks before a run about a no-dye control in a condition, never measures it silently", () => {
    const q = blankQuestion([
      { path: "/d/Gel/Gel 1.oib", condition: "Gel" },
      { path: "/d/Gel/no-FITC 1.oib", condition: "Gel" },
      { path: "/d/Gel/NC_1.oib", condition: "Gel" },
    ]);
    expect(q?.files).toEqual(["/d/Gel/no-FITC 1.oib", "/d/Gel/NC_1.oib"]);
  });

  it("never reads a blank word as the material", () => {
    expect(materialWords("Gel minus stain")).toEqual(["gel"]);
    expect(materialWords("Gel without label")).toEqual(["gel"]);
  });

  it("holds no blank word of its own: the package's list is the one to extend", () => {
    for (const file of ["names.ts", "blankMatch.ts"]) {
      expect([file, readFileSync(resolve(__dirname, file), "utf8")]).not.toEqual([file, expect.stringMatching(/blanks\?|bkgd|leeg|unstained\|/)]);
    }
  });
});
