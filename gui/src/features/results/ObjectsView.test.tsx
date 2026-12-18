import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { ObjectsView } from "./ObjectsView";

// design r4 R4-3: the menu must hold every measure objects.csv writes, the volume included
describe("the Objects view's measure menu", () => {
  it("offers every numeric objects.csv column but those that name or number an object, each named from the dictionary", () => {
    const table: Table = {
      columns: ["file", "condition", "replicate", "object", "eq_diameter_um", "volume_um3", "centroid_z_um", "centroid_y_um", "centroid_x_um"],
      rows: [
        ["a.tif", "HT29", 1, 1, 12.8, 1107, 4.97, 4.53, 3.1],
        ["a.tif", "HT29", 1, 2, 12.6, 1043, 4.96, 4.66, 8.2],
      ],
      truncated: false,
    };
    render(<ObjectsView table={table} tool="quant3d" group="condition" order={["HT29"]} control={null} threshold={null} words={{ things: "objects", thing: "Object" }} />);
    const menu = screen.getByRole("combobox", { name: "Object measure" });
    expect(within(menu).getAllByRole("option").map((o) => o.textContent)).toEqual(["Diameter (µm)", "Volume (µm³)", "Centre, z (µm)", "Centre, y (µm)", "Centre, x (µm)"]);
  });
});
