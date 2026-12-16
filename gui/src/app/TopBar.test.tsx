import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { BrandMark, MARK_SIZES } from "@/components";
import { AppShell } from "./AppShell";

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn(), files: vi.fn(), jobs: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

beforeEach(() => {
  api.roots.mockResolvedValue({ roots: [], workdir: "/work" });
  api.jobs.mockResolvedValue([]);
  api.files.mockResolvedValue({ path: "/", parent: null, entries: [] });
});

describe("the top bar", () => {
  it("shows the FluoroStats mark, named for assistive technology, in the logo's own colours", () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/" element={<p>Explore</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const mark = within(screen.getByRole("banner")).getByRole("img", { name: "FluoroStats" });
    expect(mark).toHaveAttribute("width", "16"); // the hand-tuned 16 px mark, centred in the 44 px bar
    const fills = [...mark.querySelectorAll("rect, ellipse")].map((e) => e.getAttribute("fill"));
    expect(fills.every((f) => f?.startsWith("var(--brand-"))).toBe(true);
    expect(fills).toEqual(expect.arrayContaining(["var(--brand-blue)", "var(--brand-green)", "var(--brand-red)"]));
  });
});

describe("the brand mark", () => {
  it.each(MARK_SIZES)("at %i px keeps every shape inside its square", (size) => {
    render(<BrandMark size={size} />);
    const mark = screen.getByRole("img", { name: "FluoroStats" });
    const n = (e: Element, a: string) => Number(e.getAttribute(a));
    for (const r of mark.querySelectorAll("rect")) {
      expect(n(r, "x")).toBeGreaterThanOrEqual(0);
      expect(n(r, "x") + n(r, "width")).toBeLessThanOrEqual(size);
      expect(n(r, "y") + n(r, "height")).toBeLessThanOrEqual(size);
    }
    for (const e of mark.querySelectorAll("ellipse")) {
      expect(n(e, "cx") - n(e, "rx")).toBeGreaterThanOrEqual(0);
      expect(n(e, "cy") + n(e, "ry")).toBeLessThanOrEqual(size);
    }
  });
});
