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
});
