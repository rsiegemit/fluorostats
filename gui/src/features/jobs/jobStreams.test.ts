import type { Job } from "@/api/types";
import { diffIds, JobStreams, type EventSourceLike } from "./jobStreams";

class FakeSource implements EventSourceLike {
  closed = false;
  onerror: ((ev: Event) => unknown) | null = null;
  private listeners = new Map<string, (msg: MessageEvent<string>) => void>();
  addEventListener(type: string, listener: (msg: MessageEvent<string>) => void) {
    this.listeners.set(type, listener);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: unknown) {
    this.listeners.get(type)?.({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
}

const job = (status: Job["status"]): Job => ({
  id: "a",
  kind: "depth",
  label: "Run",
  status,
  created: 1,
  started: 1,
  finished: null,
  returncode: null,
  output_dir: "/out",
  total: 2,
  done: 0,
  error: null,
});

function setup() {
  const opened: Record<string, FakeSource[]> = {};
  const streams = new JobStreams((id) => {
    const s = new FakeSource();
    (opened[id] ??= []).push(s);
    return s;
  });
  return { streams, opened };
}

describe("diffIds", () => {
  it("opens only new ids and closes only gone ones", () => {
    expect(diffIds(["a", "b"], ["b", "c"])).toEqual({ open: ["c"], close: ["a"] });
    expect(diffIds([], ["a"])).toEqual({ open: ["a"], close: [] });
    expect(diffIds(["a"], [])).toEqual({ open: [], close: ["a"] });
    expect(diffIds(["a", "b"], ["b", "a"])).toEqual({ open: [], close: [] });
  });
});

describe("JobStreams", () => {
  it("keeps exactly one connection per job, shared by every listener", () => {
    const { streams, opened } = setup();
    const releaseA = streams.subscribe("a", () => {});
    const releaseB = streams.subscribe("a", () => {});
    streams.subscribe("b", () => {});
    expect(opened.a).toHaveLength(1);
    expect(opened.b).toHaveLength(1);
    releaseA();
    expect(opened.a![0]!.closed).toBe(false);
    releaseB();
    releaseB(); // a second release is harmless
    expect(opened.a![0]!.closed).toBe(true);
    expect(streams.ids()).toEqual(["b"]);
  });

  it("gives a late listener the log received so far", () => {
    const { streams, opened } = setup();
    streams.subscribe("a", () => {});
    opened.a![0]!.emit("log", "line 1\n");
    opened.a![0]!.emit("log", "line 2\n");
    const seen: string[] = [];
    streams.subscribe("a", (state) => seen.push(state.log));
    expect(seen).toEqual(["line 1\nline 2\n"]);
    opened.a![0]!.emit("log", "line 3\n");
    expect(seen.at(-1)).toBe("line 1\nline 2\nline 3\n");
    expect(opened.a).toHaveLength(1);
  });

  it("closes the connection when the job ends, but keeps its state for listeners", () => {
    const { streams, opened } = setup();
    const states: boolean[] = [];
    streams.subscribe("a", (state) => states.push(state.ended));
    opened.a![0]!.emit("job", job("succeeded"));
    expect(opened.a![0]!.closed).toBe(true);
    expect(states.at(-1)).toBe(true);
  });

  it("opens a fresh connection after everyone left", () => {
    const { streams, opened } = setup();
    streams.subscribe("a", () => {})();
    streams.subscribe("a", () => {});
    expect(opened.a).toHaveLength(2);
  });
});
