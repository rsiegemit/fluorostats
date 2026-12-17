import { useEffect, useRef, useState } from "react";
import { Button, Notice, NoticeActions, TextInput } from "@/components";
import type { Planes, StackHeader } from "@/api/types";
import { filesAndBlanks, inPlaneRead, noPixelSize, unitsSaid } from "@/lib/dataNotes";
import { PLANES_WORDS, useAnswerPlanes } from "@/features/analyze/PlanesQuestion";
import type { Imaging } from "./thumbs";
import { filesKey, folderAnswers, rememberAnswers, type FolderAnswers, type SizeAnswer, type TimeAnswer } from "./imagingMemory";
import { commonFolder } from "./naming";
import s from "./RunPanel.module.css";

/** What the stacks' thumbnails say a run cannot know by itself: time-lapses (which time to measure) and files with no pixel size. */
interface ImagingAsks {
  /** The time-lapse files, the most time points one has, and each one's time points by path. */
  timeLapse: { n: number; points: number; byPath: Record<string, number> };
  /** The files that record no voxel size on some axis, whether any is a z-stack (a z-step to give too), and their paths;
      `blanks`: how many of the run's blanks record none too, counted apart (r15 desktop L15); `others`: how many
      stacks do record one, which the run cannot compare with the others in pixels (r19 N8). */
  uncalibrated: { n: number; z: boolean; paths: string[]; blanks?: number; others?: number; units?: string[]; xy?: boolean; inPlane?: [number, number][] };
  /** The files of a few planes that do not say whether they are z-slices or channels, the most planes one has, and their
      paths: asked over every stack, also those an analysis cannot measure as read (r14 ood M5). `paths` are those still
      to answer, `all` every such file (an answer is the run's, so it goes for each), and `said` the answer every one of
      them was given already (in Explore), which the run then takes without asking (r15 walk N15). */
  planes?: { n: number; most: number; paths: string[]; all?: string[]; said?: Planes | null };
}

/** The files among `imaging` that do not say whether their planes are z-slices or channels (`unlabelled_planes`): those
    not yet answered are asked about, unless answers given already differ (one run reads every file alike: all asked). */
export function planesAsk(imaging: ReadonlyMap<string, Imaging>): NonNullable<ImagingAsks["planes"]> {
  const unnamed = [...imaging].filter(([, im]) => (im.unlabelled_planes ?? 0) > 0);
  const answers = new Set(unnamed.flatMap(([, im]) => im.planes ?? []));
  const open = answers.size > 1 ? unnamed : unnamed.filter(([, im]) => !im.planes);
  const said = !open.length && answers.size === 1 ? [...answers][0]! : null;
  return { n: open.length, most: Math.max(0, ...open.map(([, im]) => im.unlabelled_planes ?? 0)), paths: open.map(([p]) => p), all: unnamed.map(([p]) => p), said };
}

/** How many of the blanks `paths` their headers say record no pixel size. */
export const uncalibratedBlanks = (paths: readonly string[], headers: ReadonlyMap<string, StackHeader>): number =>
  [...new Set(paths)].filter((p) => headers.get(p)?.imaging?.calibrated === false).length;

/** The time-lapses and the files without a pixel size among the stacks read (`stacks.imaging`). */
export function imagingAsks(imaging: ReadonlyMap<string, Imaging>): ImagingAsks {
  const lapses = [...imaging].filter(([, im]) => (im.time_points ?? 1) > 1);
  const bare = [...imaging].filter(([, im]) => !im.calibrated);
  // the axes each lacks (an older engine does not say: the pixel size, and the z-step of a stack)
  const lacks = (im: Imaging) => im.missing_axes ?? (im.shape[1] > 1 ? ["z", "y", "x"] : ["y", "x"]);
  const zOnly = bare.filter(([, im]) => lacks(im).every((a) => a === "z"));
  return {
    timeLapse: { n: lapses.length, points: Math.max(0, ...lapses.map(([, im]) => im.time_points ?? 1)), byPath: Object.fromEntries(lapses.map(([p, im]) => [p, im.time_points ?? 1])) },
    uncalibrated: { n: bare.length, z: bare.some(([, im]) => lacks(im).includes("z")), xy: zOnly.length < bare.length, inPlane: zOnly.map(([, im]) => [im.voxel_um[1], im.voxel_um[2]] as [number, number]), paths: bare.map(([p]) => p), others: imaging.size - bare.length, units: bare.flatMap(([, im]) => (im.unit ? [im.unit] : [])) },
  };
}

const NO_ASKS: ImagingAsks = { timeLapse: { n: 0, points: 0, byPath: {} }, uncalibrated: { n: 0, z: false, paths: [] } };

interface AskingExperiment {
  imagingAsks?: ImagingAsks;
  settings: Record<string, unknown>;
  setSetting: (name: string, value: unknown) => unknown;
  /** A manifest analysis: each time point of a time-lapse becomes a stack of its own in the draft. */
  manifestKind?: unknown;
  /** The analysis runs on the experiment's conditions (a manifest's, or a folder analysis's `--conditions`): time can be its condition. */
  sheetKind?: unknown;
  dispatch?: (a: { type: "eachTimePoint" | "timeAsCondition"; points: Record<string, number> }) => void;
  draft: { conditions: readonly { stacks: readonly { path: string; timePoint?: number }[] }[] };
}

/** The settings an answer stands for: the time to measure, and the sizes given (none for "measure in pixels"). */
const timeSet = (time: TimeAnswer | undefined, manifest: boolean): Record<string, unknown> => (!time || time === "conditions" || (time === "each" && manifest) ? {} : { time_points: time });
const sizeSet = (size: SizeAnswer | undefined): Record<string, unknown> => (!size || size === "pixels" ? {} : Object.fromEntries(Object.entries(size).filter(([name]) => name !== "pixels")));
/** Whether the answer was to measure in pixels (and slices), whatever size was given before it. */
const inPixels = (size: SizeAnswer | undefined) => size === "pixels" || !!size?.pixels;

/** The settings given in µm that files with no size measure in pixels (`cli_measure.UM_SETTINGS`); the blob size only
    when blobs seed the split, and the local threshold margin only when objects are drawn by signal: the settings that read them. */
const UM_SETTINGS = ["bg_radius_um", "local_block_um", "min_size_um3", "min_size_um2", "split_min_distance_um", "seed_sigma_um", "extent_local_otsu_um"];
/** Whether settings in µm are set: then a "measure in pixels" given while none was is asked again (r40). */
const umSettingSet = (settings: Record<string, unknown> | undefined) =>
  UM_SETTINGS.some((k) => Number(settings?.[k]) > 0 && (k !== "seed_sigma_um" || settings?.split_seeds === "log") && (k !== "extent_local_otsu_um" || settings?.split_flood === "intensity"));

/**
 * Whether Run asks about time-lapses and files without a pixel size, and the answers. Each is asked once per data
 * folder and remembered there (`imagingMemory`) until its files change, unless the settings already give a pixel
 * size; a remembered answer goes with every run (`remembered`). An answer sets the run's settings (`time_points`,
 * `pixel_size_um`, `z_step_um`) and goes with `then`, which moves on; "each time point" in an experiment of a
 * manifest analysis splits its time-lapse stacks into one stack per time point instead, and `close` lets Run be
 * pressed again on the new draft.
 */
export function useImagingAsk(ex: AskingExperiment) {
  const asks = ex.imagingAsks ?? NO_ASKS;
  const manifest = !!ex.manifestKind;
  // time as the condition splits the draft's stacks by time point, which a folder analysis on the conditions takes too
  // (a single plane over time, TYX, as much as a z-stack over time)
  const conditions = manifest || !!ex.sheetKind;
  const lapses = Object.keys(asks.timeLapse.byPath);
  const unnamed = asks.planes?.paths ?? [];
  const planes = usePlanesAnswer(unnamed, ex.settings?.planes);
  const folder = commonFolder([...lapses, ...asks.uncalibrated.paths]);
  const [, rerender] = useState(0);
  const memory = folderAnswers(folder);
  const timeFiles = filesKey(lapses);
  const sizeFiles = filesKey(asks.uncalibrated.paths);
  const time = memory.timeFiles === timeFiles ? memory.time : undefined;
  const size = memory.sizeFiles === sizeFiles && (!umSettingSet(ex.settings) || !inPixels(memory.size) || memory.sizeUm) ? memory.size : undefined;
  // an experiment's stacks already split into time points need no answer
  const unsplit = ex.draft.conditions.some((c) => c.stacks.some((st) => st.timePoint === undefined && st.path in asks.timeLapse.byPath));
  const settle = (answers: FolderAnswers, then: (set: Record<string, unknown>) => void, set: Record<string, unknown>) => {
    rememberAnswers(folder, answers);
    rerender((n) => n + 1);
    Object.entries(set).forEach(([name, value]) => ex.setSetting(name, value));
    then(set);
  };
  // per axis: a size given (typed in the settings, or answered here) stands for its own axes only, so what the files still lack is asked
  // for: a z-step alone leaves the in-plane size to ask, and a pixel size alone the z-step of a stack (r38 real-data N2)
  const answered = size && size !== "pixels" ? size : {};
  const given = (name: keyof typeof answered) => !!ex.settings?.[name] || !!answered[name];
  const wants = { xy: asks.uncalibrated.xy !== false && !given("pixel_size_um"), z: asks.uncalibrated.z && !given("z_step_um") };
  const pixelGiven = Number(ex.settings?.pixel_size_um || answered.pixel_size_um);
  return {
    /** Only the z-step is still asked for. */
    zOnly: !wants.xy,
    due: {
      time: lapses.length > 0 && (!time || (((time === "each" && manifest) || (time === "conditions" && conditions)) && unsplit)),
      calibration: asks.uncalibrated.n > 0 && !inPixels(size) && (wants.xy || wants.z),
      planes: unnamed.length > 0 && !ex.settings?.planes, // never read as z silently: asked until answered
    },
    /** The remembered answers' settings, for a run that asks nothing. */
    remembered: { ...(lapses.length ? timeSet(time, manifest) : {}), ...(asks.uncalibrated.n ? sizeSet(size) : {}), ...(asks.planes?.said && !ex.settings?.planes ? { planes: asks.planes.said } : {}) },
    time: (then: (set: Record<string, unknown>) => void, close: () => void) => ({
      ...asks.timeLapse,
      // time as the condition is offered to an analysis of the experiment's conditions, and first when every file has
      // as many time points: a time series of the same samples, where it is the honest design
      asConditions: conditions,
      series: new Set(Object.values(asks.timeLapse.byPath)).size === 1,
      onChoose: (mode: TimeAnswer) => {
        if ((mode === "each" && manifest) || (mode === "conditions" && conditions)) {
          rememberAnswers(folder, { timeFiles, time: mode });
          ex.dispatch?.({ type: mode === "each" ? "eachTimePoint" : "timeAsCondition", points: asks.timeLapse.byPath });
          return close();
        }
        settle({ timeFiles, time: mode }, then, timeSet(mode, manifest));
      },
    }),
    calibration: (then: (set: Record<string, unknown>) => void) => ({
      ...asks.uncalibrated,
      ...wants,
      // the reason the run records for the files left out at this question
      why: `no ${[wants.xy && "pixel size", wants.z && "z-step"].filter(Boolean).join(" or ")} recorded or given`,
      // the in-plane size given for files that lack it too, said as given beside the sizes the others read
      inPlaneGiven: asks.uncalibrated.xy !== false && !wants.xy && pixelGiven > 0 ? [[pixelGiven, pixelGiven] as [number, number]] : [],
      onGive: (pixel: number | null, z: number | null) => {
        // an answer in two steps keeps the first: the remembered answer is both sizes
        const both = { ...answered, ...(pixel !== null && { pixel_size_um: String(pixel) }), ...(z !== null && { z_step_um: String(z) }) };
        // a size the files still lack is asked for next, never run past (r39 app-real L1): the question stays, for that size alone
        settle({ sizeFiles, size: both }, (wants.xy && pixel === null) || (wants.z && z === null) ? () => {} : then, both);
      },
      // a size given before stays with the answer: the files' other axis is still measured in µm
      onPixels: () => settle({ sizeFiles, size: Object.keys(answered).length ? { ...answered, pixels: true } : "pixels", sizeUm: umSettingSet(ex.settings) }, then, {}),
    }),
    planes: (then: (set: Record<string, unknown>) => void) => planesQuestion(ex, asks, planes, then),
  };
}

/** Run's question on the planes files do not name: the server is told, and the run (`--planes`) given the answer. */
function planesQuestion(ex: AskingExperiment, asks: ImagingAsks, planes: ReturnType<typeof useAnswerPlanes>, then: (set: Record<string, unknown>) => void) {
  const paths = asks.planes?.paths ?? [];
  const onAnswer = (answer: Planes) =>
    void planes.answer(asks.planes?.all ?? paths, answer).then((ok) => {
      if (!ok) return;
      ex.setSetting("planes", answer);
      then({ planes: answer });
    });
  return { n: paths.length, most: asks.planes?.most ?? 0, error: planes.error, onAnswer };
}

/** The server told what the experiment's unnamed planes are, as its settings say (a page opened again, the server
    started again: it reads them as z until told), once per answer and files. */
function usePlanesAnswer(paths: readonly string[], said: unknown) {
  const planes = useAnswerPlanes();
  const key = `${String(said)}\n${filesKey(paths)}`;
  useEffect(() => {
    if (paths.length && (said === "z" || said === "channels")) void planes.answer(paths, said);
    // the answer and the files are the key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return planes;
}

/** Once the files' unnamed planes are answered (here or in Explore), what the run reads them as, with the other reading
    a click away: the server reads every view of them again, and the run takes it (r15 walk N16). */
export function PlanesSaid({ ex }: { ex: AskingExperiment }) {
  const { answer, error } = useAnswerPlanes();
  const all = ex.imagingAsks?.planes?.all ?? [];
  const said = ex.settings?.planes ?? ex.imagingAsks?.planes?.said;
  if (!all.length || (said !== "z" && said !== "channels")) return null;
  const other: Planes = said === "z" ? "channels" : "z";
  const change = () => void answer(all, other).then((ok) => ok && ex.setSetting("planes", other));
  return (
    <p className={s.context}>
      <span id="planes-said-run">{`The unnamed planes of ${all.length === 1 ? "1 file are" : `${all.length} files are`} read as ${PLANES_WORDS[said]}.`}</span>{" "}
      <Button size="sm" variant="quiet" onClick={change} aria-describedby="planes-said-run">
        {`Read as ${PLANES_WORDS[other]}`}
      </Button>
      {error && <span role="alert"> {error}</span>}
    </p>
  );
}

/** The first answer of a question takes the focus when it shows, so the keyboard is where the choice is. */
function useFirstAnswer() {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return first;
}

const files = (n: number) => (n === 1 ? "1 file is" : `${n} files are`);

/**
 * Run's question when stacks are time-lapses: it asks what to measure (the first time point, the brightest value
 * over time at every voxel, or each time point as a sample of its own) and never takes the first silently.
 */
export function TimeLapseQuestion({ n, points, onChoose, asConditions = false, series = false }: { n: number; points: number; onChoose: (mode: TimeAnswer) => void; asConditions?: boolean; series?: boolean }) {
  const first = useFirstAnswer();
  const byTime = asConditions && series;
  return (
    <Notice>
      <span id="run-time">
        {`${files(n)} a time-lapse (up to ${points} time points): which time should be measured?`}
        {asConditions
          ? " Time as the condition makes each time point a condition and each file one sample in it; each time point as a sample counts one file several times in a condition, which the tests take as independent samples."
          : " The first time point and the maximum over time measure each file once; each time point as a sample counts one file several times in a condition, which the tests take as independent samples."}
      </span>
      <NoticeActions>
        {asConditions && (
          <Button size="sm" ref={byTime ? first : undefined} onClick={() => onChoose("conditions")} aria-describedby="run-time">
            Time as the condition
          </Button>
        )}
        <Button size="sm" onClick={() => onChoose("each")} aria-describedby="run-time">
          Each time point, as a sample
        </Button>
        <Button size="sm" ref={byTime ? undefined : first} onClick={() => onChoose("first")} aria-describedby="run-time">
          The first time point
        </Button>
        <Button size="sm" onClick={() => onChoose("max")} aria-describedby="run-time">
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
export function CalibrationQuestion({ n, z, onGive, onPixels, onLeaveOut, blanks = 0, others = 0, units = [], xy = true, inPlane = [], inPlaneGiven = [] }: { n: number; z: boolean; onGive: (pixel: number | null, step: number | null) => void; onPixels: () => void; onLeaveOut?: () => void; blanks?: number; others?: number; units?: readonly string[]; xy?: boolean; inPlane?: readonly (readonly [number, number])[]; inPlaneGiven?: readonly (readonly [number, number])[] }) {
  const [pixel, setPixel] = useState("");
  const [step, setStep] = useState("");
  const given = (xy ? size(pixel) : null) ?? (z ? size(step) : null);
  // every file has its in-plane size and lacks only the z-step: said by axis, and only the z-step asked for (r31 real-data F1)
  const said = noPixelSize(z);
  const lacked = xy ? `a ${said.lacks}` : `a z-step (${inPlaneRead(inPlane, inPlaneGiven)})`;
  // the question answers the Run press: the keyboard goes to its first answer, the size
  useEffect(() => document.getElementById(xy ? "run-pixel-size" : "run-z-step")?.focus(), [xy]);
  return (
    <Notice>
      <span id="run-calibration">{`${filesAndBlanks(n + blanks, blanks)} ${n + blanks === 1 ? "is" : "are"} without ${lacked}${unitsSaid(units)}${others > 0 ? `, and ${others === 1 ? "1 other has" : `${others} others have`} one: ${xy ? "lengths in µm cannot be compared with lengths in pixels" : "depths in µm cannot be compared with depths in slices"}. Give the ${xy ? "size" : "z-step"}, or leave ${n + blanks === 1 ? "it" : "them"} out.` : xy ? `: ${said.measures} would be in ${said.unit}, not µm. Give the size, or measure in pixels.` : ": depths, volumes and lengths along z would be in slices, not µm. Give the z-step, or measure in slices."}`}</span>
      <span className={s.answers}>
        {xy && <TextInput id="run-pixel-size" aria-label="Pixel size (µm)" placeholder="Pixel size, µm" value={pixel} onChange={setPixel} />}
        {z && <TextInput id="run-z-step" aria-label="Z-step (µm)" placeholder="Z-step, µm" value={step} onChange={setStep} />}
      </span>
      <NoticeActions>
        <Button size="sm" disabled={given === null} onClick={() => onGive(xy ? size(pixel) : null, z ? size(step) : null)} aria-describedby="run-calibration">
          {xy ? "Use this size" : "Use this z-step"}
        </Button>
        {others > 0 ? (
          onLeaveOut && (
            <Button size="sm" onClick={onLeaveOut} aria-describedby="run-calibration">
              {n + blanks === 1 ? "Leave it out" : `Leave the ${n + blanks} out`}
            </Button>
          )
        ) : (
          <Button size="sm" onClick={onPixels} aria-describedby="run-calibration">
            {`Measure in ${xy ? said.unit : "slices"}`}
          </Button>
        )}
      </NoticeActions>
    </Notice>
  );
}
