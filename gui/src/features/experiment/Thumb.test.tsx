import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Thumb } from "./Thumb";

const state: { src: string | null | undefined } = { src: undefined };
vi.mock("./thumbs", () => ({ useThumb: () => state.src }));

describe("a stack's thumbnail", () => {
  it("breathes while its picture is drawn, never an empty square", () => {
    state.src = undefined;
    const { container } = render(<Thumb path="/d/a.tif" size="tile" />);
    expect(container.firstElementChild!.className).toMatch(/waiting/);
    expect(container.textContent).toBe("");
  });

  it("says so when no picture can be made", () => {
    state.src = null;
    const { container } = render(<Thumb path="/d/a.tif" size="tile" />);
    expect(container.firstElementChild!.className).toMatch(/none/);
    expect(container.textContent).toBe("No preview");
  });

  it("shows the picture once drawn", () => {
    state.src = "blob:x";
    const { container } = render(<Thumb path="/d/a.tif" size="tile" />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("blob:x");
    expect(container.firstElementChild!.className).not.toMatch(/waiting|none/);
  });
});
