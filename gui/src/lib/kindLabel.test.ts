import { kindLabel } from "./kindLabel";

describe("kindLabel", () => {
  it("names an analysis by the catalog's title, by its id until the catalog loads", () => {
    const catalog = [{ id: "domains", title: "Find round things" }] as const;
    expect(kindLabel("domains", catalog)).toBe("Find round things");
    expect(kindLabel("depth", catalog)).toBe("depth");
    expect(kindLabel("domains")).toBe("domains");
    expect(kindLabel(null)).toBe("Analysis");
  });
});
