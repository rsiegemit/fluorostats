import { render, screen } from "@testing-library/react";
import { useApp } from "@/app/store";
import { DepthColumn } from "./DepthColumn";

class Observer {
  observe() {}
  disconnect() {}
}

describe("the depth marker", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", Observer);
  });
  afterEach(() => vi.unstubAllGlobals());

  // the toolbar groups its thousands ("11,414 objects"): the marker's count read "2376 found" beside it
  it("groups the thousands of what it found, as the toolbar does", () => {
    useApp.setState({ overlay: { visible: true, previewId: "p", objects: 11414, perSlice: [10, 2376, 5] } as never, index: { z: 1, y: 0, x: 0 } });
    render(<DepthColumn step={{ axis: "z", length: 3, umPerStep: 2 }} height={300} />);
    expect(screen.getByText("2,376 found")).toBeInTheDocument();
  });

  // a screen reader speaks the slider's value text, not its index: "Depth, 1" is what a tool reading only the number hears
  it("says its depth and slice, not the slice's index, as its value text", () => {
    useApp.setState({ overlay: null, index: { z: 1, y: 0, x: 0 } });
    render(<DepthColumn step={{ axis: "z", length: 100, umPerStep: 4.8 }} height={300} />);
    const slider = screen.getByRole("slider", { name: "Depth" });
    expect(slider).toHaveAttribute("aria-valuenow", "1");
    expect(slider).toHaveAttribute("aria-valuetext", "4.8 µm, slice 2 of 100");
  });

  // the strip is the plot alone: the plane's words are the line under the image's (PointerLine), never anything over the image
  it("as a strip says nothing in words: no depth, slice or count beside the plot, for the line under the image to say", () => {
    useApp.setState({ overlay: { visible: true, previewId: "p", objects: 7, perSlice: [1, 6, 0] } as never, index: { z: 1, y: 0, x: 0 } });
    const { container } = render(<DepthColumn step={{ axis: "z", length: 3, umPerStep: 2 }} height={300} strip />);
    // (its heading and tick labels are hidden by its stylesheet; the marker's words are not drawn at all)
    expect(screen.queryByText("slice 2")).toBeNull();
    expect(screen.queryByText("6 found")).toBeNull();
    expect(container.querySelector("[class*=markerText]")).toBeNull();
    expect(screen.getByRole("slider", { name: "Depth" })).toHaveAttribute("aria-valuetext", "2 µm, slice 2 of 3");
    expect(container.querySelector("[class*=plate]")).toBeNull();
  });
});
