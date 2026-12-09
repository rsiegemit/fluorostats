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
});
