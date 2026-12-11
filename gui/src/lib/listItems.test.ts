import { joinItems, listItem, splitItems } from "./listItems";
import { parseOrder } from "@/components/OrderField";
import { orderStart } from "@/features/commands/commandModel";
import type { Command } from "@/api/types";

// The same cases as tests/test_items.py: the library reads what the interface writes.
const NAMES = [
  "4 h, early",
  "x=y",
  'say "hi"',
  "Gélatine 1 % ✓",
  "  leading spaces",
  "trailing ",
  '"quoted"',
  "plain",
  "日本語",
  "ג'ל שלט, 10 %", // Hebrew, right to left, with a comma
  "هلام ١٢", // Arabic, right to left, Arabic-Indic digits
  "明胶 水凝胶",
  "한국어 샘플",
  "12",
  "0.5",
  "-3",
  "it's 'single'",
  "a; b; c",
  ";",
];

describe("list-valued options", () => {
  it("round-trip thirty conditions of every kind", () => {
    const names = [...NAMES, ...NAMES.map((n, i) => `${n} #${i}`)].slice(0, 30);
    expect(new Set(names).size).toBe(30);
    expect(splitItems(joinItems(names))).toEqual(names);
  });

  it.each(NAMES)("bring %j back as written", (name) => {
    expect(splitItems(listItem(name))).toEqual([name]);
  });

  it("round-trip a list of any names, and leave plain names as typed", () => {
    expect(splitItems(joinItems(NAMES))).toEqual(NAMES);
    expect(joinItems(["A", "B"])).toBe("A, B");
    expect(listItem("4 h, early")).toBe('"4 h, early"');
  });

  it("read typed lists as before", () => {
    expect(splitItems(null)).toEqual([]);
    expect(splitItems(" , ,")).toEqual([]);
    expect(splitItems("A, B,, C ")).toEqual(["A", "B", "C"]);
    expect(splitItems("A,\nB")).toEqual(["A", "B"]);
    expect(splitItems('"1,5 mM"=#112233, B=#445566')).toEqual(["1,5 mM=#112233", "B=#445566"]);
    expect(splitItems('"open, never closed')).toEqual(["open, never closed"]);
    expect(splitItems('a"b, c')).toEqual(['a"b', "c"]);
  });

  it("keep every condition of an order, a name with a comma included", () => {
    // Regression (N1): "4 h, early" was split in two, refused by the trend and dropped from a figure
    const groups = ["4 h, early", "12 h", "24 h"];
    const cmd = { params: [{ name: "order", kind: "order" }] } as unknown as Command;
    const start = orderStart(cmd, groups);
    expect(start.order).toBe('"4 h, early", 12 h, 24 h');
    expect(parseOrder(start.order)).toEqual(groups);
  });
});
