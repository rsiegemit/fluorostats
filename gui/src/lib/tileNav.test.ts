import { describe, expect, it } from "vitest";
import { tileAfter, type TileBox } from "./tileNav";

// seven tiles wrapped four to a row: 0 1 2 3 / 4 5 6
const grid: TileBox[] = Array.from({ length: 7 }, (_, i) => ({ left: (i % 4) * 90, top: Math.floor(i / 4) * 100 }));

describe("tileAfter", () => {
  it("moves by one along the row and stops at the ends", () => {
    expect(tileAfter(grid, 2, "ArrowRight")).toBe(3);
    expect(tileAfter(grid, 2, "ArrowLeft")).toBe(1);
    expect(tileAfter(grid, 0, "ArrowLeft")).toBe(0);
    expect(tileAfter(grid, 6, "ArrowRight")).toBe(6);
  });

  it("goes to the nearest tile across in the row below or above", () => {
    expect(tileAfter(grid, 1, "ArrowDown")).toBe(5);
    expect(tileAfter(grid, 3, "ArrowDown")).toBe(6); // 3 has nothing under it: the nearest, the last
    expect(tileAfter(grid, 5, "ArrowUp")).toBe(1);
  });

  it("stays at the first and last rows", () => {
    expect(tileAfter(grid, 1, "ArrowUp")).toBe(1);
    expect(tileAfter(grid, 5, "ArrowDown")).toBe(5);
  });

  it("goes to either end with Home and End", () => {
    expect(tileAfter(grid, 3, "Home")).toBe(0);
    expect(tileAfter(grid, 3, "End")).toBe(6);
  });

  it("keeps a single row's tile where it is for up and down, and ignores other keys", () => {
    const row = grid.slice(0, 3);
    expect(tileAfter(row, 1, "ArrowDown")).toBe(1);
    expect(tileAfter(row, 1, "Enter")).toBe(1);
  });
});
