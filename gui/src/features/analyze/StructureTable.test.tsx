import { render, screen, within } from "@testing-library/react";
import { StructureTable } from "./StructureTable";

const row = (label: number, diameter: number, enrichment: number) => ({ label, diameter, depth: 20, zUm: 20, enrichment, sphericity: 0.9, truncated: false });

describe("StructureTable", () => {
  it("shows each column with one number of decimals, so values beside each other read alike", () => {
    render(<StructureTable rows={[row(1, 146.7, 2.11), row(2, 80, 2.1), row(3, 79.96, 1.9)]} voxelZUm={4.8} nSlices={30} />);
    const cells = (label: number) =>
      within(screen.getByRole("row", { name: new RegExp(`^Structure ${label}\\b`) }))
        .getAllByRole("cell")
        .map((c) => c.textContent);
    expect(cells(1).slice(0, 3)).toEqual(["146.7", "20.0", "2.11×"]);
    expect(cells(2).slice(0, 3)).toEqual(["80.0", "20.0", "2.10×"]);
    expect(cells(3).slice(0, 3)).toEqual(["80.0", "20.0", "1.90×"]);
  });
});
