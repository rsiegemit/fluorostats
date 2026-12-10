import { useEffect, useRef, useState } from "react";
import { Button, Notice, NoticeActions, TextInput } from "@/components";
import type { Imaging } from "./thumbs";
import s from "./RunPanel.module.css";

/** What the stacks' thumbnails say a run cannot know by itself: time-lapses (which time to measure) and files with no pixel size. */
export interface ImagingAsks {
  /** The time-lapse files, and the most time points one has. */
  timeLapse: { n: number; points: number };
  /** The files that record no voxel size on some axis, and whether any is a z-stack (a z-step to give too). */
  uncalibrated: { n: number; z: boolean };
}

/** The time-lapses and the files without a pixel size among the stacks read (`stacks.imaging`). */
export function imagingAsks(imaging: ReadonlyMap<string, Imaging>): ImagingAsks {
  const all = [...imaging.values()];
  const lapses = all.filter((im) => (im.time_points ?? 1) > 1);
  const bare = all.filter((im) => !im.calibrated);
  return {
    timeLapse: { n: lapses.length, points: Math.max(0, ...lapses.map((im) => im.time_points ?? 1)) },
    uncalibrated: { n: bare.length, z: bare.some((im) => im.shape[1] > 1) },
  };
}

const NO_ASKS: ImagingAsks = { timeLapse: { n: 0, points: 0 }, uncalibrated: { n: 0, z: false } };

/**
 * Whether Run asks about time-lapses and files without a pixel size, and the answers: each is asked
 * once for these files (unless the settings already give a pixel size), and an answer sets the
 * run's setting (`time_points`, `pixel_size_um`, `z_step_um`) and goes with `then`, which moves on.
 */
export function useImagingAsk(ex: { imagingAsks?: ImagingAsks; settings: Record<string, unknown>; setSetting: (name: string, value: unknown) => unknown; draft: { conditions: readonly unknown[] } }) {
  const asks = ex.imagingAsks ?? NO_ASKS;
  const key = `${asks.timeLapse.n}/${asks.uncalibrated.n}/${ex.draft.conditions.length}`;
  const [settled, setSettled] = useState<{ time?: string; calibration?: string }>({});
  // the answer goes on with the run too, which this render's settings do not hold yet
  const settle = (which: "time" | "calibration", then: (set: Record<string, unknown>) => void, set: Record<string, unknown> = {}) => {
    setSettled((s) => ({ ...s, [which]: key }));
    Object.entries(set).forEach(([name, value]) => ex.setSetting(name, value));
    then(set);
  };
  return {
    due: {
      time: asks.timeLapse.n > 0 && settled.time !== key,
      calibration: asks.uncalibrated.n > 0 && !ex.settings.pixel_size_um && !ex.settings.z_step_um && settled.calibration !== key,
    },
    time: (then: (set: Record<string, unknown>) => void) => ({
      ...asks.timeLapse,
      onChoose: (mode: "first" | "max") => settle("time", then, { time_points: mode }),
    }),
    calibration: (then: (set: Record<string, unknown>) => void) => ({
      ...asks.uncalibrated,
      onGive: (pixel: number | null, z: number | null) =>
        settle("calibration", then, { ...(pixel !== null && { pixel_size_um: String(pixel) }), ...(z !== null && { z_step_um: String(z) }) }),
      onPixels: () => settle("calibration", then),
    }),
  };
}

/** The first answer of a question takes the focus when it shows, so the keyboard is where the choice is. */
function useFirstAnswer() {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return first;
}

const files = (n: number) => (n === 1 ? "1 file is" : `${n} files are`);

/**
 * Run's question when stacks are time-lapses: a run measures one picture per file, so it asks which
 * (the first time point, or the brightest value over time at every voxel) and never takes the first silently.
 */
export function TimeLapseQuestion({ n, points, onChoose }: { n: number; points: number; onChoose: (mode: "first" | "max") => void }) {
  const first = useFirstAnswer();
  return (
    <Notice>
      <span id="run-time">{`${files(n)} a time-lapse (up to ${points} time points). Each file is measured as one sample: which time should be measured?`}</span>
      <NoticeActions>
        <Button size="sm" ref={first} onClick={() => onChoose("first")}>
          The first time point
        </Button>
        <Button size="sm" onClick={() => onChoose("max")}>
          The maximum over time
        </Button>
      </NoticeActions>
    </Notice>
  );
}

/** A size typed in µm, or null when it is not a positive number. */
const size = (text: string) => {
  const v = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(v) && v > 0 ? v : null;
};

/**
 * Run's question when files record no pixel size: their lengths, areas and densities would be in pixels.
 * The size can be given here (used only for files without one), or the run measures in pixels, as it says.
 */
export function CalibrationQuestion({ n, z, onGive, onPixels }: { n: number; z: boolean; onGive: (pixel: number | null, step: number | null) => void; onPixels: () => void }) {
  const [pixel, setPixel] = useState("");
  const [step, setStep] = useState("");
  const given = size(pixel) ?? (z ? size(step) : null);
  return (
    <Notice>
      <span id="run-calibration">{`${files(n)} without a pixel size: lengths, areas and densities would be in pixels, not µm. Give the size, or measure in pixels.`}</span>
      <span className={s.answers}>
        <TextInput id="run-pixel-size" aria-label="Pixel size (µm)" placeholder="Pixel size, µm" value={pixel} onChange={setPixel} />
        {z && <TextInput id="run-z-step" aria-label="Z-step (µm)" placeholder="Z-step, µm" value={step} onChange={setStep} />}
      </span>
      <NoticeActions>
        <Button size="sm" disabled={given === null} onClick={() => onGive(size(pixel), z ? size(step) : null)}>
          Use this size
        </Button>
        <Button size="sm" onClick={onPixels}>
          Measure in pixels
        </Button>
      </NoticeActions>
    </Notice>
  );
}
