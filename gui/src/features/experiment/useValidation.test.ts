// The server's check of an experiment is asked once per manifest: coming back to Experiment shows the answer at once,
// never "Checking the experiment…" again with Run dimmed (r12 desktop X6); a recheck asks afresh.
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { validateManifest } = vi.hoisted(() => ({ validateManifest: vi.fn() }));
vi.mock("@/api/client", () => ({ api: { validateManifest } }));

import { forgetValidations, useValidation } from "./useValidation";

const manifest = { title: "T", groups: [{ name: "A", stacks: [{ label: "a", path: "/d/A/a.tif" }] }] };

describe("the experiment's check", () => {
  it("is asked once per manifest and shown at once when Experiment is opened again", async () => {
    validateManifest.mockResolvedValue({ ok: true, problems: [] });
    const first = renderHook(() => useValidation("depth", manifest, [], 0));
    await waitFor(() => expect(first.result.current.state).toBe("ok"));
    first.unmount();
    const again = renderHook(() => useValidation("depth", manifest, [], 0));
    expect(again.result.current.state).toBe("ok");
    expect(validateManifest).toHaveBeenCalledTimes(1);
    again.unmount();
    forgetValidations();
    const afresh = renderHook(() => useValidation("depth", manifest, [], 0));
    expect(afresh.result.current.state).not.toBe("ok");
    await waitFor(() => expect(afresh.result.current.state).toBe("ok"));
    expect(validateManifest).toHaveBeenCalledTimes(2);
  });

  it("is asked again, quietly, when the window comes back: a folder moved meanwhile is said at once (r15 Live/Dead R15-9)", async () => {
    validateManifest.mockResolvedValueOnce({ ok: true, problems: [] }).mockResolvedValueOnce({ ok: false, problems: ["group 'A': stack /d/A/a.tif does not exist"] });
    const moved = { ...manifest, title: "M" };
    const seen: string[] = [];
    const hook = renderHook(() => {
      const v = useValidation("depth", moved, [], 0);
      seen.push(v.state);
      return v;
    });
    await waitFor(() => expect(hook.result.current.state).toBe("ok"));
    const before = seen.length;
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(hook.result.current.state).toBe("problems"));
    expect(seen.slice(before)).not.toContain("checking");
    hook.unmount();
  });

  it("never keeps a failure to ask: the next visit asks again", async () => {
    validateManifest.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: false, problems: ["x is missing"] });
    const other = { ...manifest, title: "U" };
    const first = renderHook(() => useValidation("depth", other, [], 0));
    await waitFor(() => expect(first.result.current.state).toBe("error"));
    first.unmount();
    const again = renderHook(() => useValidation("depth", other, [], 0));
    await waitFor(() => expect(again.result.current).toEqual({ state: "problems", problems: ["x is missing"] }));
  });
});
