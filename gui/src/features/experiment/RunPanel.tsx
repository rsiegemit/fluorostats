import { analysisUnfit } from "@/features/analyze/requests";
import { useEffect, useRef, useState } from "react";
import { FolderSearch } from "lucide-react";
import { ICON } from "@/components/icon";
import type { AnalysisId } from "@/api/types";
import { Button, Field, FocusHelpLine, FocusHelpProvider, Menu, Notice, NoticeActions, PresetPicker, Segmented, SettingsForm, TextInput, useSkipTo, withoutPreset } from "@/components";
import { basename, listed } from "@/lib/format";
import { SETTING_GROUPS } from "@/lib/settingGroups";
import { APP_NAME } from "@/lib/appName";
import { RUNS_FOLDER } from "@/lib/copy";
import { usePixelUnits } from "@/lib/usePixelUnits";
import { missingAxesOf } from "@/features/viewer/maths";
import { depthUnitsOf } from "@/lib/metrics";
import { rememberAnalysis } from "@/lib/defaultAnalysis";
import { useMenuFlag } from "@/lib/host/menuState";
import { FolderPicker } from "@/features/library/FolderPicker";
import { extrasLine } from "./ConditionHeader";
import { afterMarking } from "./model";
import { checkingText, runTime } from "./runEstimate";
import { BlockedNotice } from "./BlockedNotice";
import { ChannelAskQuestion } from "./ChannelAskQuestion";
import { SHORTCUTS_2D } from "./shortcuts2d";
import type { Experiment } from "./useExperiment";
import { BlanksQuestion, blanksMeaning } from "./BlanksQuestion";
import { useRunQuestions } from "./useRunQuestions";
import { useFocusRunWhenReady } from "./useFocusRunWhenReady";
import { DuplicatesQuestion, setAside } from "./Duplicates";
import { PooledQuestionView } from "./Pooled";
import { ChannelsQuestion, LabelsQuestion, NoBlankQuestion } from "./RunQuestions";
import { CalibrationQuestion, TimeLapseQuestion } from "./ImagingQuestions";
import { groupedNotes, NO_DYE_WHY, type OddChannels } from "./useChannelCheck";
import { SurfaceQuestion } from "./SurfaceQuestion";
import { PlanesQuestion } from "@/features/analyze/PlanesQuestion";
import { PresetHint } from "@/features/analyze/PresetHint";
import { PlanesSaid } from "./ImagingQuestions";
import { shallowWhy, type ShallowStacks } from "./useDepthWindows";
import { DUPLICATE_WHY } from "./useStackChecks";
import { BlankNoteList } from "./BlankNoteList";
import { offeredSettings } from "./offeredSettings";
import { DataFolderAsk } from "@/features/commands/DataFolderAsk";
import s from "./RunPanel.module.css";
import { dataFolder } from "./naming";
import { rememberedZSteps } from "./imagingMemory";

/** Where "Skip to Run" goes: Run when it can be pressed, else the status line that says why not. */
function focusRun() {
  const run = document.querySelector<HTMLButtonElement>("[data-command='run']");
  (run && !run.disabled ? run : document.querySelector<HTMLElement>("[data-run-status]"))?.focus();
}

/** The notebook column: the analysis, its settings, the control, where results go, and Run. */
export function RunPanel({ ex, onJump }: { ex: Experiment; onJump: (conditionId: string) => void }) {
  useSkipTo("Skip to Run", focusRun);
  useDepthInSlices(ex);
  return (
    <FocusHelpProvider>
    <div className={s.panel}>
      <div className={s.scroll}>
        <AnalysisHead ex={ex} />
        {ex.params.length > 0 && (
          <section className={s.section} aria-labelledby="exp-settings">
            <h3 id="exp-settings" className={s.h}>
              Settings
            </h3>
            {ex.tuneLine && <p className={s.context}>{tuneContext(ex.tuneLine, ex.tuneHolds, !!ex.analysis?.fits_windows && !ex.counts.samples)}</p>}
            {/* never the catalog's ranges shown as if they were the stacks' (r12 desktop N8) */}
            {!ex.tuneLine && !!ex.analysis?.fits_windows && !ex.counts.samples && <p className={s.context}>{UNFITTED}</p>}
            {ex.analysis && <PresetPicker analysis={ex.analysis} values={ex.settings} onApply={(set) => Object.entries(set).forEach(([name, v]) => ex.setSetting(name, v))} />}
            {ex.analysis && <PresetHint analysis={ex.analysis} values={ex.settings} stackPath={ex.draft.conditions[0]?.stacks[0]?.path} folder={dataFolder(ex.draft)} onApply={(set) => Object.entries(set).forEach(([name, v]) => ex.setSetting(name, v))} />}
            <SettingsForm params={withoutPreset(offered(ex))} values={ex.settings} onChange={ex.setSetting} channels={ex.settingsChannels} onReset={ex.resetSettings} calibration={ex.calibration} given={ex.given} unavailable={ex.unavailable} groups={SETTING_GROUPS} />
            <PlanesSaid ex={ex} />
          </section>
        )}
        <ResultsLocation ex={ex} />
      </div>
      <FocusHelpLine className={s.focusHelp} />
      <RunFooter ex={ex} onJump={onJump} />
    </div>
    </FocusHelpProvider>
  );
}

/** Depth in slices while no z-step is recorded or given for the run, whatever the in-plane size: the depth windows' help says so, as the run measures them and as
    Explore says them (r15 ood L4, r33 real-data N-1, r35 prep gaps). */
function useDepthInSlices(ex: Experiment) {
  const meta = ex.meta?.data;
  const given = ex.settings ?? {};
  // a size given for the run stands for the axes the files lack: `pixel_size_um` for y and x, `z_step_um` for z, and so
  // does the z-step answered for the file before, which the run takes again ("slices" over windows in µm)
  const zStep = given.z_step_um || (meta && rememberedZSteps().get(meta.path));
  const lacking = meta ? new Set([...missingAxesOf(meta)].filter((a) => !(a === "z" ? zStep : given.pixel_size_um))) : null;
  usePixelUnits(!!ex.analysis?.fits_windows && lacking ? depthUnitsOf(lacking) : inPixels(ex.imagingAsks, given));
}

/** Whether every stack of the experiment records no pixel size and none is given for the run: its settings in µm are then in
    pixels (px, px²), as Explore's inspector says them for one such stack, never µm² here and px² there. */
export const inPixels = (asks: Experiment["imagingAsks"], given: Record<string, unknown>): boolean =>
  !!asks && asks.uncalibrated.n > 0 && (asks.uncalibrated.others ?? 0) === 0 && asks.uncalibrated.xy !== false && !given.pixel_size_um;

/** The settings the form offers (`offeredSettings`, as Explore's): a folder run's condition source only without a sheet, and "Time-lapse files" only where a stack has time points (r14 walk-6 L11), and no 2D shortcuts to compare on single planes (r15 ood L10). */
const offered = (ex: Experiment) => offeredSettings(ex.params, { conditions: !!ex.manifestKind, timeLapse: ex.timeLapse }).filter((p) => !(p.name === SHORTCUTS_2D && ex.unavailable?.[SHORTCUTS_2D]));

/** The analysis name with a quiet "Change" menu, and one sentence on what it measures. */
function AnalysisHead({ ex }: { ex: Experiment }) {
  // the analysis the stacks will open on is not known while they are read: nothing is named that would then change (r33 real-data F1)
  const held = !ex.analysisId && !!ex.loading;
  return (
    <section className={s.head} aria-label="Analysis" aria-busy={held || undefined}>
      <div className={s.titleLine}>
        <h2 className={s.title}>{held ? "Analysis" : (ex.analysis?.title ?? "Analysis")}</h2>
        <Menu
          label="Analysis"
          // held, the menu names none either: its name never says one the heading does not, then switches
          value={held ? "" : (ex.analysis?.id ?? "")}
          items={ex.analyses.map((a) => {
            // an analysis of depth on 2D pictures (or 2D coverage on z-stacks, Live/Dead on one channel) is greyed with why,
            // never offered to fail later: Explore's rule (r14 walk-6 N5)
            const unfit = a.id === ex.analysis?.id ? null : analysisUnfit(a, ex.firstSlices, ex.firstChannels, ex.firstPicture);
            return { value: a.id, label: unfit ? `${a.title} (${unfit})` : a.title, disabled: !!unfit };
          })}
          onChange={(id) => {
            ex.setAnalysisId(id as AnalysisId);
            rememberAnalysis(id as AnalysisId);
            ex.clearSubmitError();
          }}
        >
          Change
        </Menu>
      </div>
      {ex.analysis && !held && <p className={s.summary}>{ex.analysis.summary}</p>}
      {/* first in the column, under what the run measures: never below the fold of a short window (r13 walk-3 L-a) */}
      <RunNameField ex={ex} />
    </section>
  );
}

/** The run's name; one typed for another analysis, or for the stacks of another dataset, is said so, with the way back
    to this run's own name (r12: a name typed for one dataset carried into a fill from another). */
function RunNameField({ ex }: { ex: Experiment }) {
  const [typed, setTyped] = useState<{ analysis: string | null; dataset: string | null } | null>(null);
  const shownFor = ex.analysis?.title ?? null;
  const dataset = dataFolder(ex.draft);
  const otherAnalysis = typed !== null && typed.analysis !== shownFor;
  const otherData = typed !== null && typed.dataset !== null && dataset !== null && typed.dataset !== dataset;
  const carried = ex.titleEdit !== null && (otherAnalysis || otherData);
  const typedFor = otherAnalysis ? typed.analysis : otherData ? `the stacks of ${basename(typed.dataset!)}` : null;
  return (
    <>
      <Field label="Run name" htmlFor="exp-title" inline={false}>
        <TextInput
          id="exp-title"
          value={ex.title}
          aria-describedby={carried ? "exp-title-carried" : undefined}
          onChange={(v) => {
            setTyped({ analysis: shownFor, dataset });
            ex.setTitleEdit(v);
          }}
        />
      </Field>
      {carried && (
        <p className={s.context} id="exp-title-carried">
          {`Typed for ${typedFor}.`}{" "}
          <Button
            variant="quiet"
            size="sm"
            onClick={() => {
              setTyped(null);
              ex.setTitleEdit(null);
            }}
          >
            {otherAnalysis ? "Name it for this analysis" : "Name it for these stacks"}
          </Button>
        </p>
      )}
    </>
  );
}

/** Where results go: the app's runs folder (`RUNS_FOLDER`), or one the user picks. */
function ResultsLocation({ ex }: { ex: Experiment }) {
  const [pickOut, setPickOut] = useState(false);
  const { outputBase, setOutputBase, outputPreview } = ex;
  return (
    <section className={s.section} aria-labelledby="exp-output">
      {/* the heading is for the outline only: with the field's label under the hairline, the list's fade never leaves a title
          standing alone at its edge with the field it names under the fade */}
      <h3 id="exp-output" className="visually-hidden">
        Output
      </h3>
      <Field label="Save in">
        <Segmented
          label="Save results in"
          value={outputBase ? "folder" : "workspace"}
          onChange={(v) => {
            if (v === "workspace") setOutputBase(null);
            else setPickOut(true);
          }}
          options={[
            { value: "workspace", label: RUNS_FOLDER, title: `The folder ${APP_NAME} keeps every run in` },
            { value: "folder", label: "A folder…" },
          ]}
        />
      </Field>
      {outputBase && (
        <div className={s.outRow}>
          <span className={s.outPath} title={outputPreview ?? undefined}>
            {outputPreview ? `${basename(outputBase)} / ${basename(outputPreview)}` : basename(outputBase)}
          </span>
          <Button size="sm" variant="quiet" icon={<FolderSearch {...ICON} />} onClick={() => setPickOut(true)}>
            Change
          </Button>
        </div>
      )}
      {pickOut && (
        <FolderPicker
          title="Save results in"
          // the folder last chosen, else the list of folders to choose from: never a root, which is a dataset or a library of them
          start={outputBase}
          mode={{
            kind: "folder",
            action: "Save in",
            data: dataFolder(ex.draft),
            onPick: (path) => {
              setOutputBase(path);
              setPickOut(false);
            },
          }}
          onCancel={() => setPickOut(false)}
        />
      )}
    </section>
  );
}

/** Run's one question before counting possible extra fields as samples. */
function ExtrasQuestion({ n, left, thin, onMark, onRun }: { n: number; left: string[]; thin: boolean; onMark: () => void; onRun: () => void }) {
  // the question answers the Run press: focus moves to its first answer, so the keyboard is where the choice is;
  // when marking would leave a condition thin, running as it is comes first
  const firstAnswer = useRef<HTMLButtonElement>(null);
  useEffect(() => firstAnswer.current?.focus(), []);
  // each answer carries the question, so a screen reader reads it with the focused button
  const question = left.length > 0 ? "run-extras run-extras-left" : "run-extras";
  const mark = (
    <Button key="mark" size="sm" ref={thin ? undefined : firstAnswer} onClick={onMark} aria-describedby={question}>
      {n === 1 ? "Mark it as an extra field" : "Mark them as extra fields"}
    </Button>
  );
  const runAnyway = (
    <Button key="run" size="sm" ref={thin ? firstAnswer : undefined} onClick={onRun} aria-describedby={question}>
      Run anyway
    </Button>
  );
  return (
    <Notice>
      <span id="run-extras">{`${extrasLine(n)} would be counted as samples.`}</span>{" "}
      {left.length > 0 && <span id="run-extras-left">{`Marking ${n === 1 ? "it" : "them"} would leave ${left.join(", ")}.`} </span>}
      <NoticeActions alert>{thin ? [runAnyway, mark] : [mark, runAnyway]}</NoticeActions>
    </Notice>
  );
}

/** Conditions with no sample, which a run drops: named, with one click to remove them (each removal has its Undo). */
function EmptyConditions({ ex }: { ex: Experiment }) {
  const empty = ex.emptyConditions;
  if (!empty.length) return null;
  const names = listed(empty.map((c) => c.name || "an unnamed condition"));
  const text = empty.length === 1 ? `${names} has no stacks and is not run.` : `${empty.length} conditions have no stacks and are not run: ${names}.`;
  return (
    <Notice>
      <span id="run-empty">{text}</span>{" "}
      <Button variant="quiet" size="sm" onClick={() => ex.out.removeConditions(empty.map((c) => c.id))} aria-describedby="run-empty">
        {empty.length === 1 ? "Remove it" : "Remove them"}
      </Button>
    </Notice>
  );
}

/** How many standing notes the footer shows (a warning, the design note, memory, channel and blank sentences). */
const noteCount = (ex: Experiment, lines: readonly string[]) =>
  ex.blocked ? 0 : [ex.warning, ex.designNote, ex.memoryNote].filter(Boolean).length + lines.length + (ex.blankNotes ?? []).length;

/** The footer's standing notes: a warning, memory, channel sentences the channel question doesn't already say, and the
    blanks' notes. Two or more fold under one line ("3 notes on the stacks"), so the footer never covers the settings and
    the place results go; the questions about copies and empty conditions always show, as they hold the run back, and
    so does a sentence with its own remedy that Run does not ask about (a window reaching past shallow stacks). Stacks on
    other stains are the channel question's: its status line names them and the sentence is a note in the fold, since
    Run asks the same, short, with its answers. */
function FooterNotes({ ex, lines, inFold = false }: { ex: Experiment; lines: readonly string[]; inFold?: boolean }) {
  const standing = !inFold && !ex.blocked;
  const shallow = (line: string) => ex.shallow.some((sh) => sh.text === line);
  const odd = (line: string) => notedStacks(ex.oddChannels ?? [], line).length > 0;
  const kept = standing ? lines.filter((line) => shallow(line) || (odd(line) && !ex.manifestKind)) : [];
  const asked = standing && ex.manifestKind ? lines.filter((line) => !shallow(line) && odd(line)) : [];
  const rest = lines.filter((line) => !kept.includes(line) && !asked.includes(line));
  const n = noteCount(ex, rest) + asked.length;
  const notes = (
    <>
      <ChannelNotes ex={ex} lines={asked} />
      <StandingNotes ex={ex} lines={rest} />
    </>
  );
  return (
    <>
      {!ex.blocked && <DuplicatesQuestion question={ex.duplicateQuestion} onLeaveOut={(paths) => ex.leaveOutPaths(paths, DUPLICATE_WHY)} />}
      {!ex.blocked && <PooledQuestionView question={ex.pooledQuestion} />}
      {!ex.blocked && <EmptyConditions ex={ex} />}
      <ChannelNotes ex={ex} lines={kept} />
      {(n > 1 || asked.length > 0) && !inFold ? (
        <details className={s.noteMore}>
          <summary>{`${n} ${n === 1 ? "note" : "notes"} on the ${ex.noun ?? "stack"}s`}</summary>
          <div className={s.foldedNotes}>{notes}</div>
        </details>
      ) : (
        notes
      )}
    </>
  );
}

function StandingNotes({ ex, lines }: { ex: Experiment; lines: readonly string[] }) {
  return (
    <>
      {ex.warning && !ex.blocked && <Notice>{ex.warning}</Notice>}
      {ex.designNote && !ex.blocked && <Notice>{ex.designNote}</Notice>}
      {ex.memoryNote && !ex.blocked && <Notice title={ex.memoryNote.title}>{ex.memoryNote.text}</Notice>}
      <ChannelNotes ex={ex} lines={lines} />
      <BlankNoteList notes={ex.blankNotes ?? []} onSwap={(blanks) => ex.dispatch({ type: "useBlanks", blanks })} />
    </>
  );
}

function ChannelNotes({ ex, lines }: { ex: Experiment; lines: readonly string[] }) {
  return lines.map((line) => (
    <ChannelNote
      key={line}
      line={line}
      stacks={notedStacks(ex.oddChannels ?? [], line)}
      shallow={ex.shallow.find((sh) => sh.text === line)}
      onLeaveOut={(ids) => ex.out.leaveOut(ids, NO_DYE_WHY)}
      onLeaveShallow={(sh) => ex.out.leaveOut(sh.ids, shallowWhy(sh.window))}
    />
  ));
}

/** The channel and imaging sentences the footer shows: each once, and none the question about stacks on other channels says itself. */
const footerLines = (ex: Experiment, q: ReturnType<typeof useRunQuestions>) =>
  [...new Set(ex.channelNotes ?? [])].filter((line) => q.shown !== "channels" || !groupedNotes(q.channels.odd).includes(line));

/** The question Run asks now, if any. */
function Question({ ex, q, onJump }: { ex: Experiment; q: ReturnType<typeof useRunQuestions>; onJump: (conditionId: string) => void }) {
  const showCondition = (id: string) => {
    q.noBlank.onClose();
    onJump(id);
  };
  switch (q.shown) {
    case "labels":
      return <LabelsQuestion {...q.labels} conditionOf={new Map(ex.draft.conditions.flatMap((c) => c.stacks.map((st) => [st.path, c.name.trim()] as const)))} />;
    case "extras":
      return <ExtrasQuestion n={q.extras.n} {...afterMarking(ex.draft, q.extras.blankNamed)} onMark={q.extras.onMark} onRun={q.extras.onRun} />;
    case "blanks":
      return q.blanks && <BlanksQuestion question={q.blanks.question} meaning={blanksMeaning(!!ex.manifestKind, ex.blanksUsed)} onAnswer={q.blanks.onAnswer} />;
    case "roles":
      return q.roles && <ChannelAskQuestion {...q.roles} />;
    case "channels":
      return <ChannelsQuestion {...q.channels} />;
    case "time":
      return <TimeLapseQuestion n={q.time.n} points={q.time.points} onChoose={q.time.onChoose} asConditions={q.time.asConditions} series={q.time.series} />;
    case "calibration":
      return <CalibrationQuestion n={q.calibration.n} blanks={q.calibration.blanks} others={q.calibration.others} units={q.calibration.units} z={q.calibration.z} xy={q.calibration.xy} inPlane={q.calibration.inPlane} inPlaneGiven={q.calibration.inPlaneGiven} onGive={q.calibration.onGive} onPixels={q.calibration.onPixels} onLeaveOut={() => ex.leaveOutPaths(q.calibration.paths, q.calibration.why)} />;
    case "noBlank":
      return <NoBlankQuestion conditions={q.noBlank.conditions} onRun={q.noBlank.onRun} onShow={showCondition} />;
    case "surface":
      return <SurfaceQuestion {...q.surface} />;
    case "planes":
      return <PlanesQuestion n={q.planes.n} planes={q.planes.most} error={q.planes.error} onAnswer={q.planes.onAnswer} />;
    default:
      return null;
  }
}

/** The stacks on other stains a channel sentence names (`groupedNotes` says one sentence per note), none for any other sentence. */
function notedStacks(odd: readonly OddChannels[], line: string): OddChannels[] {
  const notes = [...new Set(odd.map((o) => o.note))];
  const at = groupedNotes(odd).indexOf(line);
  return at < 0 ? [] : odd.filter((o) => o.note === notes[at]);
}

/** One channel sentence; the stacks it names can be left out right here (Undo and Put back stay on the sheet). */
function ChannelNote({ line, stacks, shallow, onLeaveOut, onLeaveShallow }: { line: string; stacks: OddChannels[]; shallow?: ShallowStacks; onLeaveOut: (ids: string[]) => void; onLeaveShallow: (s: ShallowStacks) => void }) {
  return (
    <Notice>
      {line}
      {shallow && (
        <>
          {" "}
          <Button variant="quiet" size="sm" className={s.noteButton} onClick={() => onLeaveShallow(shallow)}>
            {/* the sentence names the window and the stacks: the remedy stays short enough for one line of the column */}
            {shallow.ids.length === 1 ? "Leave this stack out" : `Leave these ${shallow.ids.length} stacks out`}
          </Button>
        </>
      )}
      {stacks.length > 0 && (
        <>
          {" "}
          <Button variant="quiet" size="sm" className={s.noteButton} onClick={() => onLeaveOut(stacks.map((o) => o.stackId))}>
            {stacks.length === 1 ? `Leave ${stacks[0]!.label} out` : `Leave the ${stacks.length} stacks out`}
          </Button>
        </>
      )}
    </Notice>
  );
}

/** Where the settings came from: "As tuned on a.tif in Explore", or "…, then changed here"; an analysis of depth fits its
    ranges to the experiment's stacks, so before any is added it says so (`unfitted`). */
export function tuneContext(tunedOn: string, holds: boolean, unfitted: boolean): string {
  const line = holds ? `As tuned on ${basename(tunedOn)} in Explore` : `Tuned on ${basename(tunedOn)} in Explore, then changed here`;
  return unfitted ? `${line}; the depth ranges are fitted to the stacks once they are added.` : line;
}

/** Said of an analysis of depth before any stack is added, with no tune to say it with. */
const UNFITTED = "The depth ranges are fitted to the stacks once they are added.";

/** A whole sentence for the status line (a screen reader reads it alone): "Question 2 of 3 before the run.", or
    "1 question before the run." when Run asks one (r13 aes X6). */
const questionCount = (of: { at: number; total: number }) => (of.total > 1 ? `Question ${of.at} of ${of.total} before the run.` : "1 question before the run.");

/** "Ready to run. 1 question comes first: stacks above the sample." One plain line: what comes first, never the detail. */
const dueText = (topics: readonly string[]) => `Ready to run. ${topics.length === 1 ? "1 question comes first" : `${topics.length} questions come first`}: ${listed(topics)}.`;

/** The experiment is of another dataset than the one open and the user has not said which to keep (`DatasetSwitch`):
    the run waits for the answer, so ⌘R never runs the other dataset's experiment unasked. */
const switchWaits = (ex: Experiment) => !!ex.switchPending && !!ex.openDataset;

/** The status line while the data question is open: never "Ready to run." under it; short, so it fits the footer at
    1280 × 800, and true of any folder that holds data, read by the run or not (r13 walk-2 L6). */
export const DATA_ASK_STATUS = "Not started: its folder holds data. Choose above where to keep its files.";

/** The footer's status line: checking, why Run waits, that a question comes first, or how long the run takes. */
interface RunStatusProps {
  ex: Experiment;
  /** Which question shows, of how many this Run asks (null: none shows). */
  of: { at: number; total: number } | null;
  topics?: readonly string[];
  onJump: (conditionId: string) => void;
  onLeftOut: () => void;
}

function RunStatus({ ex, of, topics = [], onJump, onLeftOut }: RunStatusProps) {
  if (ex.checking) return <span>{checkingText(ex.stackProgress)}</span>;
  // the run was refused for writing into its data: the question above says where its files can go
  if (ex.dataAsk) return <span>{DATA_ASK_STATUS}</span>;
  if (switchWaits(ex)) return <span>Choose above which experiment to keep: start from the dataset open now, or keep this one.</span>;
  if (ex.blocked && ex.sheetKind && !ex.counts.conditions)
    // nothing to run yet: say why in one quiet line, so the disabled button is never a mystery
    return (
      <span id="run-blocked" className={s.blockedQuiet}>
        {ex.blocked}
      </span>
    );
  if (ex.blocked) return <BlockedNotice ex={ex} onJump={onJump} onLeftOut={onLeftOut} />;
  // never "Ready to run." above the question that holds the run back
  if (of) return <span>{questionCount(of)}</span>;
  if (ex.duplicateQuestion.open) return <span>Some stacks are in the experiment more than once: choose below to run.</span>;
  if (ex.pooledQuestion.open) return <span>A condition holds the folders of one name from different folders: choose below to run.</span>;
  // a question is still to come: ready, and what Run asks first, never a bare "Ready to run." above it
  if (topics.length) return <span>{dueText(topics)}</span>;
  // with conditions, the sheet's header already says what runs: the footer gives only the time
  return <span>{runTime(ex.kind, ex.runCount)}</span>;
}

/** One sentence on what will run (or why it cannot yet), and Run. */
function RunFooter({ ex: experiment, onJump }: { ex: Experiment; onJump: (conditionId: string) => void }) {
  const q = useRunQuestions(experiment);
  // files the run leaves out as blanks are no copies to ask about
  const ex = { ...experiment, duplicateQuestion: setAside(experiment.duplicateQuestion, q.aside) };
  // stacks in it twice wait for an answer that can run, as a question does
  // while the data question is open its answers run (one primary action there): Run waits, as for a question
  const disabled = !!ex.blocked || ex.checking || ex.duplicateQuestion.open || ex.pooledQuestion.open || switchWaits(ex) || !!ex.dataAsk;
  // the menu's Run (⌘R) presses this button, so it follows the same state and asks the same questions
  useMenuFlag("runBlocked", disabled);
  const { status, run, onLeftOut } = useFocusRunWhenReady(!disabled && !q.shown, ex.checking ? null : ex.blocked, q.shown);
  // while a question shows, it comes first and the standing notes fold under one line: the footer never buries the settings
  const lines = footerLines(ex, q);
  const noted = !ex.blocked && (!!ex.warning || !!ex.designNote || !!ex.memoryNote || ex.duplicateQuestion.open || ex.pooledQuestion.open || ex.emptyConditions.length > 0 || lines.length > 0 || (ex.blankNotes ?? []).length > 0);
  const notes = <FooterNotes ex={ex} lines={lines} />;
  return (
    <footer className={s.foot} data-asking={q.shown || undefined}>
      <div className={s.scope} tabIndex={0} role="region" aria-label="Run notes">
        {/* the answer to the Run press comes first, in view and focused: never under the standing notes */}
        {ex.dataAsk && <DataFolderAsk text={ex.dataAsk} folder={basename(ex.outputBase ?? "")} busy={ex.submitting} onWrite={ex.confirmDataFolder} onKeep={() => (ex.setOutputBase(null), ex.keepInRuns())} />}
        {/* only the status line is live: the notes under it stay put, never read again on each flip */}
        <div ref={status} tabIndex={-1} data-run-status="" aria-live="polite">
          <RunStatus ex={ex} of={q.of} topics={q.topics} onJump={onJump} onLeftOut={onLeftOut} />
        </div>
        {/* the standing notes once the check is final, never one by one under "Checking…" (r13 desktop X6) */}
        {(!q.shown || ex.blocked) && !ex.checking ? notes : null}
        {/* what the planes are may unblock the experiment (planes read as z, unfit for a 2D analysis): asked even then */}
        {(!ex.blocked || q.shown === "planes") && <Question ex={ex} q={q} onJump={onJump} />}
        {q.shown && noted && (
          <details className={s.noteMore}>
            <summary>{`Notes on the ${ex.noun ?? "stack"}s`}</summary>
            <div className={s.foldedNotes}>
              <FooterNotes ex={ex} lines={lines} inFold />
            </div>
          </details>
        )}
        {ex.submitError.length > 0 && (
          <Notice tone="error" title="The run did not start.">
            {ex.submitError.join(" ")}
          </Notice>
        )}
      </div>
      <Button
        ref={run}
        variant="primary"
        className={s.run}
        data-command="run"
        // while a question is open, its answers run (or not): Run waits, as an alert's window does
        disabled={disabled || !!q.shown}
        loading={ex.submitting}
        onClick={q.press}
        aria-describedby={ex.blocked ? "run-blocked" : q.shown ? `run-${q.shown}` : undefined}
      >
        {ex.runLabel}
      </Button>
    </footer>
  );
}
