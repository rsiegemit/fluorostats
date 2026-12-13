import { describe, expect, it } from "vitest";
import type { Entry } from "@/api/types";
import { contentsText } from "./stackModel";
import { folderStacks } from "@/lib/stacks";

const entry = (name: string, over: Partial<Entry> = {}): Entry => ({ name, path: `/d/${name}`, kind: "volume", size: 1, modified: 0, ...over }) as Entry;

describe("one rule for what counts as a stack", () => {
  it("never counts a preview snapshot beside a raw stack, nor a label image, wherever stacks are counted or listed", () => {
    const entries = [
      entry("Bottom1.oib"),
      entry("Bottom1.png", { kind: "image", derived: true }),
      entry("image-labels_7.tif", { kind: "image", labels: true }),
      entry("image-final_7.tif", { kind: "image" }),
      entry("notes.csv", { kind: "other" }),
    ];
    expect(folderStacks(entries).map((e) => e.name)).toEqual(["Bottom1.oib", "image-final_7.tif"]);
    expect(contentsText(entries)).toBe("2 stacks");
  });
});
