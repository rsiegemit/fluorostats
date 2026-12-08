// One server-sent event stream per job, shared by everything that watches it (the
// jobs indicator and Results' live log). The server replays a job's log from the
// start on every connection, and browsers allow ~6 connections per host, so a
// stream is opened once, kept while anyone listens, and closed when nobody does.

import { emptyStream, isFinal, parseJobEvent, reduceStream, type JobEvent, type StreamState } from "./jobModel";

/** The slice of EventSource the registry uses (a fake in tests). */
export interface EventSourceLike {
  addEventListener(type: string, listener: (msg: MessageEvent<string>) => void): void;
  close(): void;
  onerror: ((ev: Event) => unknown) | null;
}

/** Called with the stream's state so far (at once on subscribing) and the event that changed it. */
export type StreamListener = (state: StreamState, event: JobEvent | null) => void;

interface Entry {
  source: EventSourceLike;
  state: StreamState;
  listeners: Set<StreamListener>;
}

/** Which ids to open and which to close to go from the streams held to the ones wanted. */
export function diffIds(held: Iterable<string>, wanted: Iterable<string>): { open: string[]; close: string[] } {
  const have = new Set(held);
  const want = new Set(wanted);
  return { open: [...want].filter((id) => !have.has(id)), close: [...have].filter((id) => !want.has(id)) };
}

export class JobStreams {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly open: (id: string) => EventSourceLike) {}

  /** Listen to job `id`'s stream, opening it if nobody else is; returns the release. */
  subscribe(id: string, listener: StreamListener): () => void {
    const entry = this.entries.get(id) ?? this.connect(id);
    entry.listeners.add(listener);
    listener(entry.state, null);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      entry.listeners.delete(listener);
      if (entry.listeners.size === 0 && this.entries.get(id) === entry) {
        entry.source.close();
        this.entries.delete(id);
      }
    };
  }

  /** Ids with an open (or ended but still watched) stream. */
  ids(): string[] {
    return [...this.entries.keys()];
  }

  private connect(id: string): Entry {
    const source = this.open(id);
    const entry: Entry = { source, state: emptyStream, listeners: new Set() };
    const handle = (type: string) => (msg: MessageEvent<string>) => {
      const event = parseJobEvent(type, msg.data);
      entry.state = reduceStream(entry.state, event);
      // The server ends the stream when the job ends; never let the browser reconnect.
      if (event.type === "job" && isFinal(event.job.status)) source.close();
      [...entry.listeners].forEach((l) => l(entry.state, event));
    };
    source.addEventListener("log", handle("log"));
    source.addEventListener("job", handle("job"));
    source.onerror = () => source.close();
    this.entries.set(id, entry);
    return entry;
  }
}
