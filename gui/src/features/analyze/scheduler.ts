// Live-preview scheduling: debounce changes, run one computation at a time, and
// only ever report the result of the newest request.

export interface SchedulerHandlers<Req, Res> {
  run: (req: Req) => Promise<Res>;
  onStart: (req: Req) => void;
  onResult: (res: Res, req: Req) => void;
  onError: (err: unknown, req: Req) => void;
}

export interface PreviewScheduler<Req> {
  /** Ask for a preview; it starts after the debounce (or now with `immediate`). */
  request: (req: Req, immediate?: boolean) => void;
  /** Forget pending and running work; a running result will be ignored. */
  cancel: () => void;
}

/**
 * At most one computation runs at a time (previews are heavy on a lab PC); a
 * request made while one runs waits for it, and only the latest waiting request
 * is kept. A result is reported only when no newer request has been made since
 * its own, so a slow old answer never overwrites a newer one.
 *
 * By design, a superseded preview is not stopped: the server cannot cancel a
 * computation once it has started, so it runs to the end and its answer is
 * dropped. The newest request is sent as soon as that computation finishes,
 * and it is the only one sent: requests made in between replace each other
 * rather than queueing, so there is never a backlog to work through.
 */
export function createPreviewScheduler<Req, Res>(handlers: SchedulerHandlers<Req, Res>, delayMs = 400): PreviewScheduler<Req> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let generation = 0; // bumped by every request and cancel
  let running = false;
  let waiting: { req: Req; gen: number } | null = null;

  const start = (req: Req, gen: number) => {
    running = true;
    handlers.onStart(req);
    handlers
      .run(req)
      .then(
        (res) => gen === generation && handlers.onResult(res, req),
        (err) => gen === generation && handlers.onError(err, req),
      )
      .finally(() => {
        running = false;
        const next = waiting;
        waiting = null;
        if (next && next.gen === generation) start(next.req, next.gen);
      });
  };

  const launch = (req: Req, gen: number) => {
    timer = null;
    if (running) waiting = { req, gen };
    else start(req, gen);
  };

  return {
    request(req, immediate = false) {
      generation += 1;
      const gen = generation;
      if (timer) clearTimeout(timer);
      if (immediate) launch(req, gen);
      else timer = setTimeout(() => launch(req, gen), delayMs);
    },
    cancel() {
      generation += 1;
      if (timer) clearTimeout(timer);
      timer = null;
      waiting = null;
    },
  };
}
