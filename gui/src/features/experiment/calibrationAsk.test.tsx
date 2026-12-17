// The pixel-size question asks per axis: a size given answers its own axes only, in either order (r38 real-data N2).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useImagingAsk } from "./ImagingQuestions";
import { filesKey } from "./imagingMemory";

const Wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const paths = ["/d/A/a.tif", "/d/A/b.tif"];
const uncalibrated = { n: 2, z: true, xy: true, paths };
const ask = (settings: Record<string, unknown>, set: (name: string, v: unknown) => unknown = () => {}, asks = uncalibrated) =>
  renderHook(() => useImagingAsk({ imagingAsks: { timeLapse: { n: 0, points: 0, byPath: {} }, uncalibrated: asks }, settings, setSetting: set, draft: { conditions: [] } }), { wrapper: Wrapper }).result;

describe("the pixel-size question on stacks that lack both sizes", () => {
  beforeEach(() => localStorage.clear());

  it("asks for both, then for the in-plane size alone once a z-step is typed", () => {
    expect(ask({}).current.due.calibration).toBe(true);
    const zFirst = ask({ z_step_um: "2" });
    expect(zFirst.current.due.calibration).toBe(true);
    expect(zFirst.current.zOnly).toBe(false);
    expect(zFirst.current.calibration(() => {})).toMatchObject({ xy: true, z: false });
    expect(ask({ z_step_um: "2", pixel_size_um: "0.5" }).current.due.calibration).toBe(false);
  });

  it("asks for the z-step alone once a pixel size is typed, saying the in-plane size was given", () => {
    const pixelFirst = ask({ pixel_size_um: "0.5" });
    expect(pixelFirst.current.due.calibration).toBe(true);
    expect(pixelFirst.current.zOnly).toBe(true);
    expect(pixelFirst.current.calibration(() => {})).toMatchObject({ xy: false, z: true, inPlaneGiven: [[0.5, 0.5]] });
  });

  it("keeps the first answer given in the question when the second completes it, in either order", () => {
    for (const [first, second] of [[[null, 2], [0.5, null]], [[0.5, null], [null, 2]]] as const) {
      localStorage.clear();
      const set: Record<string, unknown> = {};
      const result = ask(set, (name, v) => (set[name] = v));
      act(() => result.current.calibration(() => {}).onGive(first[0], first[1]));
      // the experiment's settings now hold the first answer: the question still asks for the other
      const next = ask({ ...set });
      expect(next.current.due.calibration).toBe(true);
      act(() => next.current.calibration(() => {}).onGive(second[0], second[1]));
      expect(JSON.parse(localStorage.getItem("fluorostats.imagingAnswers")!)["/d/A"]).toMatchObject({ sizeFiles: filesKey(paths), size: { pixel_size_um: "0.5", z_step_um: "2" } });
      expect(ask({ ...set }).current.due.calibration).toBe(false);
    }
  });

  it("runs on only once every size the files lack is given: one alone is kept and the other asked for (r39 app-real L1)", () => {
    for (const [first, second] of [[[null, 2], [0.5, null]], [[0.5, null], [null, 2]]] as const) {
      localStorage.clear();
      const set: Record<string, unknown> = {};
      const goOn = vi.fn();
      const result = ask(set, (name, v) => (set[name] = v));
      act(() => result.current.calibration(goOn).onGive(first[0], first[1]));
      expect(goOn).not.toHaveBeenCalled();
      // the question stays, for the size still missing
      const next = ask({ ...set });
      expect(next.current.due.calibration).toBe(true);
      act(() => next.current.calibration(goOn).onGive(second[0], second[1]));
      expect(goOn).toHaveBeenCalledOnce();
    }
    // both at once, or the one size a question asks for alone, go on at once
    localStorage.clear();
    const both = vi.fn();
    const asked = ask({});
    act(() => asked.current.calibration(both).onGive(0.5, 2));
    const alone = vi.fn();
    const zAsked = ask({ pixel_size_um: "0.5" });
    act(() => zAsked.current.calibration(alone).onGive(null, 2));
    expect([both.mock.calls.length, alone.mock.calls.length]).toEqual([1, 1]);
  });

  it("keeps a z-step given before the answer to measure in pixels, for the folder reopened (r38 real-data N2)", () => {
    const set: Record<string, unknown> = {};
    const first = ask(set, (name, v) => (set[name] = v));
    act(() => first.current.calibration(() => {}).onGive(null, 2));
    const pixels = ask({ ...set });
    expect(pixels.current.due.calibration).toBe(true);
    act(() => pixels.current.calibration(() => {}).onPixels());
    // the folder opened again in a new session: its settings are empty, the answers are the folder's
    const reopened = ask({});
    expect(reopened.current.due.calibration).toBe(false);
    expect(reopened.current.remembered).toEqual({ z_step_um: "2" });
  });

  it("is answered by measuring in pixels, and not asked again for what the files record", () => {
    const set: Record<string, unknown> = {};
    const result = ask({ z_step_um: "2" }, (name, v) => (set[name] = v));
    act(() => result.current.calibration(() => {}).onPixels());
    expect(ask({ z_step_um: "2" }).current.due.calibration).toBe(false);
    // stacks that lack only the z-step, with one typed: nothing left to ask
    expect(ask({ z_step_um: "2" }, undefined, { ...uncalibrated, xy: false }).current.due.calibration).toBe(false);
  });

  // r40: a "measure in pixels" from before a preset was chosen let its µm settings run in pixels unasked
  it("asks again once settings in µm are set, if pixels were chosen without them, and then remembers", () => {
    const first = ask({});
    act(() => first.current.calibration(() => {}).onPixels());
    expect(ask({}).current.due.calibration).toBe(false);
    expect(ask({ seed_sigma_um: 3, split_seeds: "distance" }).current.due.calibration).toBe(false); // a blob size no split reads
    expect(ask({ extent_local_otsu_um: 3, split_flood: "distance" }).current.due.calibration).toBe(false); // a margin only objects drawn by signal read
    expect(ask({ extent_local_otsu_um: 3, split_flood: "intensity" }).current.due.calibration).toBe(true);
    const preset = { bg_radius_um: 8, min_size_um3: 50 };
    const again = ask(preset);
    expect(again.current.due.calibration).toBe(true);
    act(() => again.current.calibration(() => {}).onPixels());
    expect(ask(preset).current.due.calibration).toBe(false);
    expect(ask({}).current.due.calibration).toBe(false);
  });
});
