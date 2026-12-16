import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Entry, EntryKind } from "@/api/types";
import { ScriptTables } from "./ScriptTables";

const { api } = vi.hoisted(() => ({ api: { files: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));

const entry = (name: string, kind: EntryKind = "other"): Entry => ({ name, path: `/out/sweep/${name}`, kind, size: 1, modified: 0, format: null, reader_missing: null });

function Where() {
  const { search } = useLocation();
  return <p data-testid="where">{search}</p>;
}

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/results?path=%2Fout%2Fsweep"]}>
        <Routes>
          <Route path="/results" element={<><ScriptTables path="/out/sweep" fallback={<p>not a results folder</p>} /><Where /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("a folder of tables a script wrote (r14 walk-1 M-l)", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {};
  });
  beforeEach(() => vi.clearAllMocks());

  it("lists its tables under a notice saying a script wrote them, and opens each on its own page", async () => {
    api.files.mockResolvedValue({ path: "/out/sweep", parent: "/out", entries: [entry("sub", "folder"), entry("per_sample.csv"), entry("notes.txt"), entry("contrasts.csv")] });
    show();
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent(/^Tables a script wrote \(2 tables\)\. “sweep” has no run record \(run_config\.json\): a script wrote these tables, not a FluoroStats run/);
    expect(note).toHaveTextContent(/any p-values in it are the script's, not tests FluoroStats ran\.$/);
    const list = screen.getByRole("listbox", { name: "Tables in sweep" });
    expect(list.querySelectorAll("[role=option]")).toHaveLength(2);
    await userEvent.dblClick(screen.getByRole("option", { name: /per_sample\.csv/ }));
    expect(screen.getByTestId("where").textContent).toBe("?tablePath=%2Fout%2Fsweep%2Fper_sample.csv");
  });

  it("says it is not a results folder when it holds no table", async () => {
    api.files.mockResolvedValue({ path: "/out/sweep", parent: "/out", entries: [entry("notes.txt")] });
    show();
    expect(await screen.findByText("not a results folder")).toBeInTheDocument();
  });
});
