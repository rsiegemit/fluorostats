import { fireEvent, render, screen } from "@testing-library/react";
import { NumberInput } from "./Slider";

describe("NumberInput", () => {
  it("clamps, commits on Enter and steps with arrows", () => {
    const changes: number[] = [];
    render(<NumberInput value={1.5} min={1} max={4} step={0.5} onChange={(v) => changes.push(v)} aria-label="x" />);
    const box = screen.getByLabelText("x");
    fireEvent.change(box, { target: { value: "9" } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(changes).toEqual([4, 2]);
  });

  it("never sends an open limit itself: typing it reverts, an arrow stops short of it", () => {
    const changes: number[] = [];
    render(<NumberInput value={0.1} min={0} max={1} open={[true, true]} step={0.1} onChange={(v) => changes.push(v)} aria-label="x" />);
    const box = screen.getByLabelText("x") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "0" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("0.1");
    fireEvent.change(box, { target: { value: "-3" } });
    fireEvent.blur(box);
    expect(box.value).toBe("0.1");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.change(box, { target: { value: "0.05" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(changes).toEqual([0.05]);
  });
});
