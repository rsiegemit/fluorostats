import { describe, expect, it } from "vitest";
import type { Job } from "./types";
import { JOBS_IDLE_POLL_MS, JOBS_POLL_MS, jobsPollMs } from "./hooks";

const job = (status: Job["status"]) => ({ id: status, status }) as Job;

describe("how often the runs are asked for", () => {
  it("often while one runs or waits, rarely when none does, so an idle app goes quiet", () => {
    expect(jobsPollMs([job("succeeded"), job("running")])).toBe(JOBS_POLL_MS);
    expect(jobsPollMs([job("queued")])).toBe(JOBS_POLL_MS);
    expect(jobsPollMs([job("succeeded"), job("failed")])).toBe(JOBS_IDLE_POLL_MS);
    expect(jobsPollMs(undefined)).toBe(JOBS_POLL_MS); // not read yet: soon
    expect(JOBS_IDLE_POLL_MS).toBeGreaterThan(JOBS_POLL_MS);
  });
});
