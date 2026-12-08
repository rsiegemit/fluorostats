import { createPreviewScheduler } from "./scheduler";

interface Deferred {
  req: string;
  resolve: (v: string) => void;
  reject: (e: unknown) => void;
}

function setup(delay = 400) {
  const calls: Deferred[] = [];
  const results: string[] = [];
  const errors: unknown[] = [];
  const started: string[] = [];
  const sch = createPreviewScheduler<string, string>(
    {
      run: (req) =>
        new Promise((resolve, reject) => {
          calls.push({ req, resolve, reject });
        }),
      onStart: (req) => started.push(req),
      onResult: (res) => results.push(res),
      onError: (e) => errors.push(e),
    },
    delay,
  );
  return { sch, calls, results, errors, started };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createPreviewScheduler", () => {
  it("debounces: only the last of quick changes runs, after the delay", () => {
    const { sch, calls } = setup();
    sch.request("a");
    vi.advanceTimersByTime(200);
    sch.request("b");
    vi.advanceTimersByTime(399);
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(calls.map((c) => c.req)).toEqual(["b"]);
  });

  it("runs at once when asked to", () => {
    const { sch, calls } = setup();
    sch.request("now", true);
    expect(calls.map((c) => c.req)).toEqual(["now"]);
  });

  it("runs one at a time, then the newest waiting request; the superseded result is ignored", async () => {
    const { sch, calls, results, started } = setup();
    sch.request("a", true);
    sch.request("b", true);
    sch.request("c", true);
    expect(calls.map((c) => c.req)).toEqual(["a"]);
    calls[0]!.resolve("A");
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.req).toBe("c");
    expect(started).toEqual(["a", "c"]);
    calls[1]!.resolve("C");
    await vi.waitFor(() => expect(results).toEqual(["C"]));
  });

  it("ignores errors of superseded requests but reports current ones", async () => {
    const { sch, calls, errors } = setup();
    sch.request("a", true);
    sch.request("b");
    calls[0]!.reject(new Error("old"));
    await flush();
    expect(errors).toEqual([]);
    vi.advanceTimersByTime(400);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    calls[1]!.reject(new Error("new"));
    await vi.waitFor(() => expect(errors).toHaveLength(1));
  });

  it("sends only the newest of many debounced changes after the running one, with no backlog", async () => {
    const { sch, calls, results } = setup();
    sch.request("a", true);
    for (const r of ["b", "c", "d", "e"]) {
      sch.request(r);
      vi.advanceTimersByTime(400); // each debounce fires while "a" still runs
    }
    expect(calls.map((c) => c.req)).toEqual(["a"]);
    calls[0]!.resolve("A");
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.req).toBe("e");
    calls[1]!.resolve("E");
    await flush();
    vi.advanceTimersByTime(5000);
    await flush();
    expect(calls).toHaveLength(2);
    expect(results).toEqual(["E"]);
  });

  it("drops pending and running work on cancel", async () => {
    const { sch, calls, results } = setup();
    sch.request("a", true);
    sch.request("b");
    sch.cancel();
    vi.advanceTimersByTime(1000);
    calls[0]!.resolve("A");
    await flush();
    await flush();
    expect(calls).toHaveLength(1);
    expect(results).toEqual([]);
  });
});
