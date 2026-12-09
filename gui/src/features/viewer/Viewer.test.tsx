import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { Viewer } from "./Viewer";
import { DisplayPanel } from "./DisplayPanel";
import { factsText, pointerText } from "./PointerLine";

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
    expect(pointerText({ x: 10, y: 20, z: 3, value: 142 }, META.voxel_size_um, false)).toBe("Pointer at 25, 50 µm, value 142");
    expect(pointerText({ x: 1, y: 2, z: 3, value: null }, META.voxel_size_um, true)).toBe("Pointer at 2.5, 5 µm, 14.4 µm deep");
  });

  it("otherwise gives the stack's size and calibration", () => {
    expect(factsText(META)).toBe("128 × 96 × 24 px, 2.5 µm per pixel, 4.8 µm between slices");
    const flat = { ...META, shape: [1, 1, 96, 128], voxel_size_um: [1, 1, 2], voxel_size_source: "default" } as unknown as StackMeta;
    expect(factsText(flat)).toBe("128 × 96 px, 2 × 1 µm per pixel (not calibrated)");
  });
});
