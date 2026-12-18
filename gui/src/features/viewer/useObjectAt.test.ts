import { describe, expect, it } from "vitest";
import { showsObjects } from "./overlayDisplay";
import { objectText } from "./useObjectAt";

const ONE = { id: 12, volume_um3: 1234.4, area_um2: null, eq_diameter_um: 13.31, centroid_um: [12, 45.6, 78.9] as [number, number, number] };

describe("the object under the pointer", () => {
  it("says its number, size and centre in µm on a calibrated stack", () => {
    expect(objectText(ONE, [2, 0.5, 0.5], "z:file,y:file,x:file")).toBe("Object 12: 1,234 µm³, 13.3 µm across, centre at 78.9, 45.6 µm, 12 µm deep");
  });

  it("says voxels, pixels and slices where the stack has no voxel size, never placeholder µm", () => {
    const o = { ...ONE, volume_um3: 8, centroid_um: [3, 4, 5] as [number, number, number] };
    expect(objectText(o, [1, 1, 1], "z:default,y:default,x:default")).toBe("Object 12: 8 voxels, centre at 5, 4 px, slice 4");
  });

  it("gives a 2D image's object its area", () => {
    const o = { ...ONE, volume_um3: null, area_um2: 12.5, eq_diameter_um: 3.99, centroid_um: [0, 4, 5] as [number, number, number] };
    expect(objectText(o, [1, 0.5, 0.5], "y:file,x:file")).toMatch(/^Object 12: 13 µm², 3.99 µm across, centre at 5, 4 µm/);
    expect(objectText(o, [1, 1, 1], "y:default,x:default")).toMatch(/^Object 12: 13 pixels, centre at 5, 4 px/);
  });

  it("sizes a single plane's object by x and y alone: its z has no size to calibrate, and there is no slice to name", () => {
    const o = { ...ONE, volume_um3: null, area_um2: 108, eq_diameter_um: 11.7, centroid_um: [0, 12.2, 12] as [number, number, number] };
    expect(objectText(o, [1, 0.5, 0.5], "z:default,y:file,x:file")).toBe("Object 12: 108 µm², 11.7 µm across, centre at 12, 12.2 µm");
    expect(objectText(o, [1, 1, 1], "z:default,y:default,x:default")).toBe("Object 12: 108 pixels, centre at 12, 12 px");
  });
});

describe("what the outlines show", () => {
  it("shows each object once the preview counted some, unless everything found was chosen", () => {
    expect(showsObjects(null)).toBe(false);
    expect(showsObjects({ objects: 0 })).toBe(false);
    expect(showsObjects({})).toBe(false);
    expect(showsObjects({ objects: 3 })).toBe(true);
    expect(showsObjects({ objects: 3, show: "found" })).toBe(false);
  });
});
