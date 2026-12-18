import { rowShape, stageBox } from "./stageFit";

const shape = { stacked: false, depthRoom: 132, stripRoom: 48 };

describe("the image and its depth column in a stage", () => {
  // 720 × 450 at 200 %: the stage's row is 350 × 302 px
  const room = { width: 350, height: 302 };

  it("keeps the column's words beside a tall stack, which the height limits whatever the column", () => {
    // 3 : 4: the strip would give it 226 px, the column leaves 218
    const { box, compact } = stageBox({ width: 96, height: 128 }, room, true, shape);
    expect(compact).toBe(false);
    expect(box).toEqual({ width: 218, height: 290 });
  });

  it("narrows the column to a strip where that makes a square stack much larger", () => {
    const { box, compact, depthHeight } = stageBox({ width: 96, height: 96 }, room, true, shape);
    expect(compact).toBe(true);
    // the row's width less the strip, the height still the limit: 80 % of the row and more
    expect(box).toEqual({ width: 302, height: 302 });
    expect(box.width / room.width).toBeGreaterThanOrEqual(0.8);
    expect(depthHeight).toBeNull();
  });

  // Live/Dead's toolbar has a legend row, so the row is 252 px tall at 200 % zoom: 252 px of image against the column's 218
  it("narrows it where the gain is a sixth, as at 200 % zoom with Live/Dead's legend row, and not where it is a few percent", () => {
    const { box, compact } = stageBox({ width: 96, height: 96 }, { width: 350, height: 252 }, true, shape);
    expect([compact, box.width]).toEqual([true, 252]);
    expect(stageBox({ width: 96, height: 96 }, { width: 560, height: 440 }, true, shape).compact).toBe(false);
  });

  it("keeps the column where the strip would gain nothing, and takes none where there is no depth", () => {
    expect(stageBox({ width: 96, height: 128 }, { width: 544, height: 484 }, true, shape).compact).toBe(false);
    const flat = stageBox({ width: 96, height: 96 }, room, false, shape);
    expect(flat.compact).toBe(false);
    expect(flat.box).toEqual({ width: 302, height: 302 });
  });

  it("shares the height with the column under the image where the row stacks", () => {
    const { box, depthHeight, compact } = stageBox({ width: 96, height: 96 }, { width: 300, height: 400 }, true, { ...shape, stacked: true });
    expect([depthHeight, box.height, compact]).toEqual([190, 190, false]);
  });

  it("reads the widths from the row's style, and has its own where the style names none", () => {
    expect(rowShape(null)).toEqual({ stacked: false, depthRoom: 160, stripRoom: 48 });
    const row = document.createElement("div");
    row.style.setProperty("--depth-col-w", "112px");
    row.style.setProperty("--depth-strip-w", "36px");
    document.body.append(row);
    expect(rowShape(row)).toMatchObject({ depthRoom: 132, stripRoom: 44 });
    row.remove();
  });

  // r3 L4: a token of 0 read as missing, and a stage shorter than the gap gave a negative height
  it("takes a width of 0 as 0, and never a negative height on a tiny stage", () => {
    const row = document.createElement("div");
    row.style.setProperty("--depth-strip-gap", "0px");
    document.body.append(row);
    expect(rowShape(row).stripRoom).toBe(40);
    row.remove();
    const tiny = stageBox({ width: 96, height: 96 }, { width: 300, height: 10 }, true, { ...shape, stacked: true });
    expect([tiny.depthHeight, tiny.box.height]).toEqual([0, 0]);
  });
});
