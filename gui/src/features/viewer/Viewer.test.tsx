import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { Viewer } from "./Viewer";
import { DisplayPanel } from "./DisplayPanel";
import { factsText, lineText, PointerLine, pointerText } from "./PointerLine";

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe("with no stack open", () => {
  beforeEach(() => useApp.getState().openStack(null));

  it("the viewer draws nothing (Explore shows the Recent screen instead)", () => {
    const { container } = wrap(<Viewer />);
    expect(container).toBeEmptyDOMElement();
  });

  it("the display panel says what will appear", () => {
    wrap(<DisplayPanel />);
    expect(screen.getByText("Nothing to display yet")).toBeInTheDocument();
  });
});

const META = { shape: [1, 24, 96, 128], voxel_size_um: [4.8, 2.5, 2.5], voxel_size_source: "file" } as unknown as StackMeta;

describe("the line under the image", () => {
  it("says where the pointer is in µm, with the depth only on a side view", () => {
    expect(pointerText({ x: 10, y: 20, z: 3, value: 142 }, META.voxel_size_um, false)).toBe("Pointer at 25.0, 50.0 µm, value 142");
    expect(pointerText({ x: 1, y: 2, z: 3, value: null }, META.voxel_size_um, true)).toBe("Pointer at 2.50, 5.00 µm, 14.4 µm deep");
    // one precision for the pair, and a reading of a float stack rounded as the others
    expect(pointerText({ x: 3, y: 5, z: 0, value: 12.345678 }, [1, 3.33, 3.33], false)).toBe("Pointer at 10.0, 16.7 µm, value 12.35");
  });

  // the pointer's place was the part cut off at 1100 px, with the object's depth at its end
  it("says the object alone while the pointer is over one, where it is when over none, and the stack's facts when it is off the image", () => {
    const object = { id: 12, volume_um3: 1234.4, area_um2: null, eq_diameter_um: 13.31, centroid_um: [12, 45.6, 78.9] as [number, number, number] };
    const cursor = { x: 10, y: 20, z: 3, value: null };
    expect(lineText(cursor, object, META, false, null)).toBe("Object 12: 1,234 µm³, 13.3 µm across, centre at 78.9, 45.6 µm, 12.0 µm deep");
    expect(lineText(cursor, null, META, false, null)).toBe("Pointer at 25.0, 50.0 µm");
    expect(lineText(null, null, META, false, "A projection")).toBe("A projection");
    expect(lineText(null, null, META, false, null)).toBe(factsText(META));
  });

  it("otherwise gives the stack's size and calibration", () => {
    expect(factsText(META)).toBe("128 × 96 × 24 px, 2.5 µm per pixel, 4.8 µm between slices");
    const flat = { ...META, shape: [1, 1, 96, 128], voxel_size_um: [1, 1, 2], voxel_size_source: "default" } as unknown as StackMeta;
    expect(factsText(flat)).toBe("128 × 96 px, pixel size not calibrated");
    const noZ = { ...META, voxel_size_source: "z:default,y:file,x:file" } as unknown as StackMeta;
    expect(factsText(noZ)).toBe("128 × 96 × 24 px, 2.5 µm per pixel, z-step not calibrated");
  });

  it("says where the pointer is in pixels and slices when the file records no size", () => {
    expect(pointerText({ x: 10, y: 20, z: 3, value: null }, [1, 1, 1], true, "z:default,y:default,x:default")).toBe("Pointer at 10, 20 px, slice 4");
    expect(pointerText({ x: 10, y: 20, z: 3, value: 7 }, [2, 0.5, 0.5], true, "z:default,y:file,x:file")).toBe("Pointer at 5.0, 10.0 µm, slice 4, value 7");
  });
});

// the depth column as a strip says nothing in words: its depth, slice and count are the line under the image's first words
describe("the line under the image, with the depth column a strip", () => {
  const step = { axis: "z" as const, length: 24, umPerStep: 4.8 };

  it("begins with the plane's depth, slice and count, then says what it says without them", () => {
    useApp.setState({ cursor: null, overlay: { visible: true, previewId: "p", objects: 9, perSlice: Array.from({ length: 24 }, (_, i) => (i === 6 ? 4 : 1)) } as never, index: { z: 6, y: 0, x: 0 } });
    const { container } = wrap(<PointerLine meta={META} withDepth={false} projection={null} strip={step} />);
    expect(container.textContent).toBe(`28.8 µm · slice 7 · 4 found${factsText(META)}`);
    // read once: the depth slider names the same to a screen reader
    expect(screen.getByText("28.8 µm · slice 7 · 4 found")).toHaveAttribute("aria-hidden", "true");
  });

  it("is the line it was without the strip", () => {
    const { container } = wrap(<PointerLine meta={META} withDepth={false} projection={null} />);
    expect(container.textContent).toBe(factsText(META));
  });
});
