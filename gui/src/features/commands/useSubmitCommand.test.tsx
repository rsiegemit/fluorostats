import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api, ApiError } from "@/api/client";
import type { Job, JobIn } from "@/api/types";
import { useSubmitCommand } from "./useSubmitCommand";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

const body: JobIn = { kind: "stats", input_file: "/lab/results/run/per_stack.csv", output_dir: "/lab/results/mine", params: {} };
const refusal = "‘mine’ is inside ‘results’, a folder this run reads its data from, and FluoroStats never writes into your data without asking.";
const refusedOnce = () =>
  vi
    .spyOn(api, "submitJob")
    .mockRejectedValueOnce(new ApiError(409, refusal, [], "data_folder"))
    .mockResolvedValueOnce({ id: "j1" } as Job);

describe("a command refused for writing into its data", () => {
  afterEach(() => vi.restoreAllMocks());

  it("asks, naming the folder, and only a yes sends that very folder back as agreed", async () => {
    const submit = refusedOnce();
    const done = vi.fn();
    const { result } = renderHook(() => useSubmitCommand(done), { wrapper });
    await act(() => result.current.submit(body));
    expect(result.current.ask).toBe(refusal);
    expect(result.current.error).toBeNull();
    expect(done).not.toHaveBeenCalled();
    await act(() => result.current.confirm());
    expect(submit).toHaveBeenLastCalledWith({ ...body, confirm_output: "/lab/results/mine" });
    expect(done).toHaveBeenCalled();
  });

  it("keeps the run with the app's runs on the other answer", async () => {
    const submit = refusedOnce();
    const { result } = renderHook(() => useSubmitCommand(() => {}), { wrapper });
    await act(() => result.current.submit(body));
    await act(() => result.current.withRuns());
    expect(submit).toHaveBeenLastCalledWith({ ...body, output_dir: null });
    expect(result.current.ask).toBeNull();
  });

  it("says any other refusal as it is, with nothing to agree to", async () => {
    vi.spyOn(api, "submitJob").mockRejectedValueOnce(new ApiError(422, "no column area"));
    const { result } = renderHook(() => useSubmitCommand(() => {}), { wrapper });
    await act(() => result.current.submit(body));
    expect(result.current.error).toBe("no column area");
    expect(result.current.ask).toBeNull();
  });
});
