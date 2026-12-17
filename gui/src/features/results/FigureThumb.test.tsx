import { fireEvent, render } from "@testing-library/react";
import { FigureThumb } from "./FigureThumb";

// design r1b L4: the list's prints were black squares (and, for an overlay, nothing) until each whole file loaded
describe("a figure's print in the list", () => {
  it("asks for a small print of the figure, not the whole file", () => {
    const { container } = render(<FigureThumb path="/run/qc/a.png" bare={false} />);
    const src = container.querySelector("img")!.getAttribute("src")!;
    expect(src).toContain("/api/raw?");
    expect(src).toContain("max_dim=");
    expect(src).not.toContain("download");
  });

  it("is a neutral block until the print has loaded, then the print", () => {
    const { container } = render(<FigureThumb path="/run/qc/a.png" bare />);
    const cell = container.firstElementChild as HTMLElement;
    expect(cell.hasAttribute("data-loaded")).toBe(false);
    expect(cell.className).toMatch(/thumbWaiting/);
    fireEvent.load(container.querySelector("img")!);
    expect(cell.getAttribute("data-loaded")).toBe("true");
    expect(cell.className).not.toMatch(/thumbWaiting/);
  });

  it("stays the block when the print cannot be loaded", () => {
    const { container } = render(<FigureThumb path="/run/gone.png" bare={false} />);
    fireEvent.error(container.querySelector("img")!);
    expect((container.firstElementChild as HTMLElement).className).toMatch(/thumbWaiting/);
  });
});
