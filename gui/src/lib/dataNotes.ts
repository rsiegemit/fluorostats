// What a run noted about its data (run_config.json's `notes`, the command line's
// `notes.DataNote`): a pixel size it did not find, a time-lapse read as one time point,
// a channel taken by position, saturated or NaN voxels. Said in the run's header, its
// record and its Methods paragraph, never only in its log.

import { listed, upperFirst, countWord, numberWord, count, sig3 } from "./format";
import { inInterfaceWords, settingLabelOf } from "./flagWords";
import type { PixelUnits } from "./metrics";
import { isObj } from "./jsonValues";
import { pyG } from "./windows";

/** A note: its kind, its text and the numbers the text states, as fields (`notes.DataNote.fields`). */
interface DataNote {
  code: string;
  text: string;
  [field: string]: unknown;
}

/** The run's notes on its data (none for a run that records none, or an older run). */
export function runDataNotes(config: unknown): DataNote[] {
  const raw = isObj(config) && Array.isArray(config.notes) ? config.notes.filter(isObj) : [];
  return raw.flatMap((n) => (typeof n.code === "string" && typeof n.text === "string" ? [{ ...n, code: n.code, text: n.text }] : []));
}

/** The columns a run whose files mix units (some with a pixel size, some without) left out of its summaries, plots and
    tests: its `mixed_units` note names them (`report.unit_measures_left_out`), so the interface never draws or tests them. */
export function measuresLeftOut(config: unknown): ReadonlySet<string> {
  const left = runDataNotes(config).find((n) => n.code === "mixed_units")?.left_out;
  return new Set(Array.isArray(left) ? left.filter((c): c is string => typeof c === "string") : []);
}

/** Whether every file the run read records no pixel size and none was given for the run: its lengths, areas and
    densities are all in pixels (1 µm per pixel was assumed). A run of some calibrated files keeps µm, and says which
    files are in pixels in its notes. */
export function measuredInPixels(config: unknown): boolean {
  const notes = runDataNotes(config);
  const bare = new Set(notes.filter((n) => n.code === "uncalibrated" && axesOf(n).some((a) => a === "y" || a === "x")).map((n) => noteFile(n.text)));
  return bare.size > 0 && bare.size >= filesMeasured(config) && !notes.some((n) => n.code === "pixel_size_given");
}

/** The axes a `pixel_size_given` note says the run gave a size for: its `size_um` fields. */
function givenAxes(note: DataNote): string[] {
  if (isObj(note.size_um)) return Object.keys(note.size_um);
  // exception SIN-2: runs written before `size_um` existed say the axes only in the note's text ("no y/x calibration in the file; using …")
  return /\bno ((?:[a-z]\/)*[a-z]) calibration/.exec(note.text)?.[1]?.split("/") ?? ["y", "x"];
}

/** What the run gave a size for, as its notes say it: "pixel size" (y and x), "z-step", or both, never the one for the
    other (r37 synthetic F1). */
function givenWhat(notes: readonly DataNote[]): string[] {
  const axes = new Set(notes.flatMap(givenAxes));
  return [axes.has("y") || axes.has("x") ? "pixel size" : "", axes.has("z") ? "z-step" : ""].filter(Boolean);
}

/** Where the in-plane pixel size of the files a run measured came from: "recorded" in every file, "given" for every file
    (the size the user gave for the run, `pixel_size_given` notes on y and x), or "mixed" when some files recorded one and
    the rest were given it (r37 real-data N3). A z-step given for the run leaves the pixel size as the files recorded it. */
export function pixelSizeSource(config: unknown): "recorded" | "given" | "mixed" {
  const inPlane = runDataNotes(config).filter((n) => n.code === "pixel_size_given" && givenWhat([n]).includes("pixel size"));
  const given = new Set(inPlane.map((n) => noteFile(n.text)));
  return given.size === 0 ? "recorded" : given.size >= filesMeasured(config) ? "given" : "mixed";
}

/** How many files a run measured: those it read, less the ones it could not read (its record's failures), which measured
    nothing, in pixels or µm. */
function filesMeasured(config: unknown): number {
  const read = isObj(config) && isObj(config.files_read) ? config.files_read : {};
  const files = [read.files, read.stacks].find(Array.isArray) ?? [];
  return files.length - (isObj(config) && Array.isArray(config.failures) ? config.failures.length : 0);
}

/** Whether every file the run read has no z-step, with or without its in-plane size: what runs along z (depths) is then
    in slices. Read from the `uncalibrated` notes' `axes`, never from their text: a z-step given for the run leaves no z
    note on the files it covers, so those files count short. */
export function measuredInSlices(config: unknown): boolean {
  const bare = runDataNotes(config).filter((n) => n.code === "uncalibrated");
  return bare.length > 0 && bare.every((n) => axesOf(n).includes("z")) && new Set(bare.map((n) => noteFile(n.text))).size >= filesMeasured(config);
}

/** How a run's units show: slices for a depth analysis (`depthwise`: its lengths are all depths) of files with no z-step,
    else pixels for files with no pixel size, else µm. */
export const runUnits = (config: unknown, depthwise: boolean): PixelUnits => (depthwise && measuredInSlices(config) ? "slices" : measuredInPixels(config));

/** The axes an `uncalibrated` note says have no size ("z", "y", "x"): its `axes` field. */
function axesOf(note: DataNote): string[] {
  if (Array.isArray(note.axes)) return note.axes.filter((a): a is string => typeof a === "string");
  // exception SIN-2: runs written before the note carried `axes` say them only in its text ("no z/y/x calibration")
  return /\bno ((?:[a-z]\/)*[a-z]) calibration/.exec(note.text)?.[1]?.split("/") ?? ["y", "x"];
}

/** Whether the files' `uncalibrated` notes lack only the z-step: the in-plane size was read, so lengths and areas in the
    image plane are in µm and only what runs along z (depths, volumes) is in slices (r31 real-data F1). */
const lacksOnlyZ = (notes: readonly DataNote[]) => notes.length > 0 && notes.every((n) => axesOf(n).every((a) => a === "z"));

/** What files with no pixel size are measured in, said here for Run's question, the summary and the record alike: a file
    that lacks the z-step too has its depths and volumes in slices (`z`: some file lacks it, by the notes' `axes`). */
export const noPixelSize = (z: boolean) => ({ lacks: z ? "pixel size or z-step" : "pixel size", measures: z ? "lengths, depths, areas, volumes and densities" : "lengths, areas and densities", unit: z ? "pixels and slices" : "pixels", per: z ? "pixel and per slice" : "pixel" });
const lacksZ = (notes: readonly DataNote[]) => notes.some((n) => axesOf(n).includes("z"));

/** "the in-plane size, 0.124 µm, was read": the sizes (y, x) the files gave, each once; "was given" for the size the user
    gave for the run (`given`), "read or given" for both; "the in-plane size was read" when none is known. */
export function inPlaneRead(read: readonly (readonly [number, number])[], given: readonly (readonly [number, number])[] = []): string {
  const said = [...new Set([...read, ...given].map(([y, x]) => (y === x ? pyG(sig3(y)) : `${pyG(sig3(y))} × ${pyG(sig3(x))}`)))];
  const how = given.length ? (read.length ? "read or given" : "given") : "read";
  return said.length ? `the in-plane size, ${listed(said)} µm, was ${how}` : "the in-plane size was read";
}

/** The in-plane sizes (y, x) the `uncalibrated` notes say were read from the file (`read_um`) or given for the run (`given_um`). */
const inPlaneSizes = (notes: readonly DataNote[], field: "read_um" | "given_um"): [number, number][] =>
  notes.flatMap((n) => {
    const sizes = n[field];
    return isObj(sizes) && typeof sizes.y === "number" && typeof sizes.x === "number" ? [[sizes.y, sizes.x] as [number, number]] : [];
  });
const inPlaneOf = (notes: readonly DataNote[]) => inPlaneRead(inPlaneSizes(notes, "read_um"), inPlaneSizes(notes, "given_um"));

/** The file a note is about: its leading "folder/name.ext: " (`notes.about`), else the whole note. */
const noteFile = (text: string) => /^([^:]+\.[A-Za-z0-9]+): /.exec(text)?.[1] ?? text;

/** The blanks the run read (`files_read.backgrounds`), as its notes name a file: "folder/name.ext". */
function blankFiles(config: unknown): Set<string> {
  const read = isObj(config) && isObj(config.files_read) ? config.files_read : {};
  const paths = Array.isArray(read.backgrounds) ? read.backgrounds.filter((p): p is string => typeof p === "string") : [];
  return new Set(paths.map((p) => p.split(/[\\/]/).slice(-2).join("/")));
}

/** The kind a note is said under: its code, except a `read_as_mask` note that asks whether the channel is the right one
    (its `right_channel` field, `qc.read_as_mask`), a caution of its own. */
const ASKS_RIGHT_CHANNEL = "read_as_mask:right_channel";
const kindOf = (n: DataNote) => (n.code === "read_as_mask" && n.right_channel === true ? ASKS_RIGHT_CHANNEL : n.code);

/** The most files a note names one by one; more are only counted. */
const MAX_FILES_NAMED = 8;

/** The notes by kind, each kind with how many files it names (`blanks` of them the run's blanks), its notes and their texts, in the order first noted. */
function byKind(config: unknown): { code: string; n: number; blanks: number; texts: string[]; notes: DataNote[] }[] {
  const kinds = new Map<string, DataNote[]>();
  for (const note of runDataNotes(config)) kinds.set(kindOf(note), [...(kinds.get(kindOf(note)) ?? []), note]);
  const blanks = blankFiles(config);
  return [...kinds].map(([code, notes]) => {
    const texts = notes.map((note) => inInterfaceWords(note.text, Array.isArray(note.left_out) ? note.left_out.filter((c): c is string => typeof c === "string") : []));
    const named = new Set(texts.map(noteFile));
    return { code, n: named.size, blanks: [...named].filter((f) => blanks.has(f)).length, texts, notes };
  });
}

/** "6 files and 2 blanks", "6 files", "2 blanks": the files of `n` that are not blanks, and the blanks apart (r15 desktop L15). */
export function filesAndBlanks(n: number, blanks: number, word: (n: number) => string = (k) => String(k)): string {
  const plural = (k: number, one: string) => `${word(k)} ${one}${k === 1 ? "" : "s"}`;
  const samples = n - blanks;
  return [samples > 0 || blanks === 0 ? plural(samples, "file") : "", blanks > 0 ? plural(blanks, "blank") : ""].filter(Boolean).join(" and ");
}

/** "3 files", "1 time-lapse file". */
const files = (n: number, kind = "") => `${n} ${kind ? `${kind} ` : ""}${n === 1 ? "file" : "files"}`;
const maxOverTime = (texts: readonly string[]) => texts.some((t) => /maximum over time/.test(t));
/** The common depth blanks were averaged over, as the run's note gives it (", 0–139.2 µm"), or "". */
const commonDepth = (notes: readonly DataNote[]) => {
  const [first] = notes;
  // exception SIN-2: runs written before common_depth_um existed say it only in the note's text
  const depth = typeof first?.common_depth_um === "number" ? `0–${pyG(first.common_depth_um)} µm` : /common depth, (0–[\d.]+ µm)/.exec(first?.text ?? "")?.[1];
  return depth ? `, ${depth}` : "";
};

/** The empty channels the notes name, once each, counted from 1 ("channel 3", "channels 1 and 3"): an unused channel, not a file with no contrast (r14 ood N3). */
function emptyChannels(notes: readonly DataNote[]): string {
  // exception SIN-2: runs written before `channel` existed name it only in the note's text
  const said = (n: DataNote) => (typeof n.channel === "number" ? [String(n.channel + 1)] : (/: channel (\d+) holds /.exec(n.text)?.[1] ?? []));
  const at = [...new Set(notes.flatMap(said))].sort((a, b) => Number(a) - Number(b));
  return at.length === 1 ? `channel ${at[0]}` : at.length ? `channels ${listed(at)}` : "a channel";
}

/** The channels holding signal that the notes name, once each, counted from 1 ("channel 2", "channels 1 and 4"): a file's
    `signal` field (`qc.check_values`), the one place it is said. */
function signalChannels(notes: readonly DataNote[]): string {
  const at = [...new Set(notes.flatMap((n) => (Array.isArray(n.signal) ? n.signal.filter((c): c is number => typeof c === "number").map((c) => String(c + 1)) : [])))].sort((a, b) => Number(a) - Number(b));
  return at.length === 1 ? `channel ${at[0]}` : at.length ? `channels ${listed(at)}` : "some channels";
}

/** What a run's unlabelled planes were read as, as its notes say: "z-slices", "channels", or both. */
const planesAs = (texts: readonly string[]) =>
  [...new Set(texts.map((t) => (/read as channels/.test(t) ? "channels" : "z-slices")))].join(" or ");

/** The largest share of an image the run's crop notes give as cropped ("up to 40 % of an image"), or "". */
function mostCropped(notes: readonly DataNote[]): string {
  // exception SIN-2: runs written before cropped_pct existed say it only in the note's text
  const share = (n: DataNote) => (typeof n.cropped_pct === "number" ? n.cropped_pct : Number(/cropped (\d+) %/.exec(n.text)?.[1] ?? NaN));
  const shares = notes.map(share).filter((x) => !Number.isNaN(x));
  return shares.length ? ` (up to ${Math.max(...shares)} % of an image)` : "";
}

/** One kind's words: from how many files, its notes' texts, how many of the files are blanks, and the notes themselves. */
type Words = (n: number, texts: readonly string[], blanks: number, notes: readonly DataNote[]) => string;

/** The length units the files' uncalibrated notes say the program does not read ("'furlong'"), once each: the note's
    `unit` field (`io._record_calibration`; several units of one file joined by ", "). */
const unreadUnitsSaid = (notes: readonly DataNote[]) => unitsSaid(notes.flatMap((n) => (typeof n.unit === "string" && n.unit ? [n.unit] : [])));

/** " (its length unit 'furlong' is not one this program reads)" when a file's pixel size is in a unit no table reads
    (`says`: each file's unit as the engine gives it, "furlong"; several of one file joined by ", "), else "". */
export function unitsSaid(says: readonly string[]): string {
  const units = [...new Set(says.flatMap((u) => u.split(", ")))].map((u) => `'${u}'`);
  if (!units.length) return "";
  return units.length === 1 ? ` (its length unit ${units[0]} is not one this program reads)` : ` (their length units ${listed(units)} are not ones this program reads)`;
}

/** What the channels read as a mask are, from the notes' fields: two-valued notes carry `low` and `high`, a label image's `ids`. */
function maskKinds(notes: readonly DataNote[]): string {
  const labels = notes.filter((n) => typeof n.ids === "number").length;
  if (labels === 0) return "a channel of only two values";
  return labels === notes.length ? "a channel that is a label image" : "a channel of only two values or a label image";
}

/** The switches a `looks_like_labels` hint sends the reader to, each as the interface says it: the option or setting the
    engine named, in the note's `switch` field (a Live/Dead run has one per channel). */
const labelSwitches = (notes: readonly DataNote[]) =>
  // exception SIN-2: runs written before the note carried `switch` named the one switch a single-channel analysis has
  [...new Set(notes.map((n) => (typeof n.switch === "string" ? n.switch : "--channel-is-labels")))].map((k) => inInterfaceWords(k)).join(" or ");

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Whether a note's Live/Dead size limit was replaced by the default pixels (`diameter_um`, `size_px`), not measured. */
const replacedLimit = (n: DataNote) => typeof n.diameter_um === "number" && typeof n.size_px === "number";

/** The settings in µm the `um_in_pixels` notes name (their `settings`) as measured at 1 µm per pixel, once each, by their
    labels in quotes: a size limit replaced by the default pixels is said apart, never as measured (r42 HV-E). */
const umSettings = (notes: readonly DataNote[]) =>
  listed([...new Set(notes.flatMap((n) => strings(n.settings).filter((k) => !(k === "min_diameter_um" && replacedLimit(n)))))].map((k) => `“${settingLabelOf(k)}”`));

/** A run's `um_in_pixels` notes in clauses: the settings measured at 1 µm per pixel (`measured`, from their labels and the
    axes assumed) and, apart, a size limit the default pixels replaced; "" for none. */
function umClauses(notes: readonly DataNote[], measured: (labels: string, per: string, size: string) => string): string[] {
  const { per } = umAssumed(notes);
  const size = umSizeLimit(notes);
  const replaced = notes.some(replacedLimit);
  const labels = umSettings(notes);
  return [labels ? measured(labels, per, replaced ? "" : size) : "", replaced ? size : ""].filter(Boolean);
}

/** What the files of `um_in_pixels` notes lack and what was assumed instead, from the axes the notes name (`axes`). */
function umAssumed(notes: readonly DataNote[]): { lacks: string; per: string } {
  // exception SIN-2: runs written before the note carried `axes` checked the pixel size only
  const axes = new Set(notes.flatMap((n) => (Array.isArray(n.axes) ? strings(n.axes) : ["y", "x"])));
  const xy = axes.has("y") || axes.has("x");
  return { lacks: [xy ? "pixel size" : "", axes.has("z") ? "z-step" : ""].filter(Boolean).join(" or "), per: [xy ? "pixel" : "", axes.has("z") ? "slice" : ""].filter(Boolean).join(" and per ") };
}

/** "the 50 µm³ size limit came to 25 voxels" ("25–30 voxels" over files of different sizes), from the notes' `size_um3`
    (`size_um2`) and `size_voxels`; "" when no note gives the size limit. */
function umSizeLimit(notes: readonly DataNote[]): string {
  // Live/Dead's size limit, a disk's diameter, which a stack with no pixel size replaces by the default pixels (r41 HV-C)
  const replaced = notes.find((n) => typeof n.diameter_um === "number" && typeof n.size_px === "number");
  if (replaced) return `the ${pyG(replaced.diameter_um as number)} µm size limit was replaced by the default of ${replaced.size_px as number} px`;
  const sized = notes.filter((n) => typeof n.size_voxels === "number" && (typeof n.size_um3 === "number" || typeof n.size_um2 === "number"));
  if (!sized.length) return "";
  const volume = typeof sized[0]!.size_um3 === "number";
  const voxels = sized.map((n) => n.size_voxels as number);
  const [lo, hi] = [Math.min(...voxels), Math.max(...voxels)];
  return `the ${pyG((volume ? sized[0]!.size_um3 : sized[0]!.size_um2) as number)} ${volume ? "µm³" : "µm²"} size limit came to ${lo === hi ? lo : `${lo}–${hi}`} ${volume ? "voxels" : "px"}`;
}

/** The pixels a Live/Dead run applied in place of its size limit in µm when no stack it measured has a pixel size (every
    file's `um_in_pixels` note gives `size_px`); null when any stack measured the limit in the sample. */
export function defaultSizeLimit(config: unknown): number | null {
  const replaced = runDataNotes(config).filter((n) => n.code === "um_in_pixels" && typeof n.size_px === "number");
  if (!replaced.length || new Set(replaced.map((n) => noteFile(n.text))).size < filesMeasured(config)) return null;
  return replaced[0]!.size_px as number;
}

/** The size limit a run applied, in voxels (pixels), when every file it measured noted that its µm³ (µm²) limit was
    applied along an axis with no size (`um_in_pixels` with `size_voxels`): "25 voxels", "25–30 voxels"; null otherwise,
    when the limit in µm stands as given. */
export function appliedSizeLimit(config: unknown): string | null {
  const sized = runDataNotes(config).filter((n) => n.code === "um_in_pixels" && typeof n.size_voxels === "number");
  if (!sized.length || new Set(sized.map((n) => noteFile(n.text))).size < filesMeasured(config)) return null;
  const voxels = sized.map((n) => n.size_voxels as number);
  const [lo, hi] = [Math.min(...voxels), Math.max(...voxels)];
  return `${lo === hi ? lo : `${lo}–${hi}`} ${typeof sized[0]!.size_um3 === "number" ? "voxels" : "pixels"}`;
}

/** The size limit the `size_limit` notes say in the sample: "50 µm³" (`size_um3`, `size_um2`) or "6.8 µm across"
    (Live/Dead's `across_um`), when every note gives one; "" when any limit was counted in pixels. */
function sizeLimitInSample(notes: readonly DataNote[]): string {
  const said = notes.map((n) => (typeof n.size_um3 === "number" ? `${pyG(n.size_um3)} µm³` : typeof n.size_um2 === "number" ? `${pyG(n.size_um2)} µm²` : typeof n.across_um === "number" ? `${pyG(n.across_um)} µm across` : ""));
  return said.length && said.every(Boolean) ? listed([...new Set(said)]) : "";
}

const SUMMARY: Record<string, Words> = {
  uncalibrated: (n, _texts, blanks, notes) => {
    if (lacksOnlyZ(notes)) return `${filesAndBlanks(n, blanks)} with no z-step${unreadUnitsSaid(notes)} (${inPlaneOf(notes)}): depths, volumes and lengths along z are in slices`;
    const said = noPixelSize(lacksZ(notes));
    return `${filesAndBlanks(n, blanks)} with no ${said.lacks}${unreadUnitsSaid(notes)}: ${said.measures} are in ${said.unit}`;
  },
  pixel_size_given: (n, _, __, notes) => `${files(n)} measured with the ${givenWhat(notes).join(" and ")} given for the run`,
  time_points: (n, texts) => `${files(n, "time-lapse")}: ${maxOverTime(texts) ? "the maximum over time was measured" : "only the first time point was measured"}`,
  index_axis: (n) => `${files(n)} with several positions or steps: only the first was read`,
  read_as_2d: (n) => `${files(n)} that could not be read as a stack, read as one 2D image`,
  channel_position: (n) => `${files(n)} measured on a channel taken by position, not by name`,
  channel_by_elimination: (n) => `${files(n)} measured on the one channel that is no nuclear stain or transmitted light, not named for a dye`,
  channel_first_of_several: (n) => `${files(n)} with several channels named for a green dye: the first was measured`,
  read_as_mask: (n, _texts, _blanks, notes) => `${files(n)} with ${maskKinds(notes)}: read as a mask, measured as given and not thresholded`,
  [ASKS_RIGHT_CHANNEL]: (n, texts, _blanks, notes) => {
    const named = [...new Set(texts.map(noteFile))];
    // the channel the note names (`qc.read_as_mask`'s `channel` field: "dead"), so the question is about that one
    const which = [...new Set(notes.flatMap((x) => (typeof x.channel === "string" ? [x.channel] : [])))];
    const ask = which.length ? `is the ${listed(which)} channel the right one?` : "is this the right channel?";
    return `${files(n)}${named.length <= MAX_FILES_NAMED ? ` (${listed(named)})` : ""} read as a label image, as asked, but nearly every pixel is foreground or the values do not look like numbered objects: ${ask}`;
  },
  looks_like_labels: (n, _texts, _blanks, notes) => `${files(n)} with a channel that looks like a label image, measured as a picture: if it is one, turn on ${labelSwitches(notes)}`,
  series_as_samples: (n) => `${files(n, "multi-image")} measured image by image, each image a sample`,
  size_limit: (n, _texts, _blanks, notes) => `${files(n)} where the size limit (${sizeLimitInSample(notes) || "in pixels"}) dropped most of the signal`,
  um_in_pixels: (n, _texts, blanks, notes) => {
    const said = umClauses(notes, (labels, per, size) => `${labels} measured with 1 µm per ${per} assumed${size ? ` (${size})` : ""}`);
    return `${filesAndBlanks(n, blanks)} with no ${umAssumed(notes).lacks}: ${said.join("; ")}`;
  },
  saturated: (n) => `${files(n)} with saturated pixels`,
  nan: (n) => `${files(n)} with voxels that are not a number`,
  negative: (n) => `${files(n)} with values below zero`,
  no_contrast: (n) => `${files(n)} with no contrast (one value everywhere)`,
  empty_channel: (n, _, __, notes) => `${files(n)} with ${emptyChannels(notes)} holding one value everywhere, beside channels that vary`,
  signal_channels: (n, _, __, notes) => `${files(n)} with signal in only ${signalChannels(notes)}, the other channels holding one value everywhere`,
  lossy: (n) => `${files(n, "lossy JPEG")} measured`,
  cropped: (n, _, __, notes) => `${files(n)} cropped of a uniform border${mostCropped(notes)}`,
  blanks_common_depth: (_, __, ___, notes) => `Blanks averaged over their common depth${commonDepth(notes)}`,
  planes_unsaid: (n, texts, blanks) => `${filesAndBlanks(n, blanks)} not saying whether ${n === 1 ? "its" : "their"} planes are z-slices or channels: read as ${planesAs(texts)}`,
  time_points_as_samples: (n) => `${files(n, "time-lapse")} counted as several samples: repeated measures of one sample. The run's tables test them as independent (flagged); this view does not`,
  time_points_as_conditions: (n) => `${files(n)} in every time-point condition: the comparisons do not pair them`,
};

/** The notes as one warning per kind (how many files, and each note behind it); a kind this interface does not know is said as written. */
export function dataNoteWarnings(config: unknown): { summary: string; detail: string }[] {
  return byKind(config).map(({ code, n, blanks, texts, notes }) => ({ summary: SUMMARY[code]?.(n, texts, blanks, notes) ?? texts[0]!, detail: texts.join(" ") }));
}

/** The Record's notes on the data: each kind once, with the files it names ("2 files with no pixel size: … (A/s1.tif and
    B/s1.tif)."), never the per-file sentence repeated; a kind this interface does not know, as written. */
export function recordNoteLines(config: unknown): string[] {
  return byKind(config).map(({ code, n, blanks, texts, notes }) => {
    const summary = SUMMARY[code];
    if (!summary) return texts.join(" ");
    const line = summary(n, texts, blanks, notes);
    const named = [...new Set(texts.map(noteFile))].filter((f) => !texts.includes(f) && !line.includes(f));
    const said = named.length && named.length <= MAX_FILES_NAMED ? ` (${listed(named)})` : "";
    return line.endsWith("?") && !said ? line : `${line}${said}.`;
  });
}

/** "Two files", "12 files", starting a sentence. */
const Files = (n: number, kind = "") => `${countWord(n)} ${kind ? `${kind} ` : ""}${n === 1 ? "file" : "files"}`;
const was = (n: number) => (n === 1 ? "was" : "were");

/** The pixel size a run gave its uncalibrated files, as its note gives it ("y 0.5 µm, x 0.5 µm"), or "". */
const givenSize = (notes: readonly DataNote[]) => {
  const [first] = notes;
  // exception SIN-2: runs written before size_um existed say it only in the note's text
  if (!isObj(first?.size_um)) return /given for the run \(([^)]*)\)/.exec(first?.text ?? "")?.[1] ?? "";
  return Object.entries(first.size_um).flatMap(([axis, um]) => (typeof um === "number" ? [`${axis} ${pyG(um)} µm`] : [])).join(", ");
};

/** "Six files and two blanks", starting a sentence. */
const FilesAndBlanks = (n: number, blanks: number) => upperFirst(filesAndBlanks(n, blanks, numberWord));

const SENTENCE: Record<string, Words> = {
  uncalibrated: (n, _texts, blanks, notes) => {
    if (lacksOnlyZ(notes)) return `${FilesAndBlanks(n, blanks)} recorded no z-step (${inPlaneOf(notes)}); ${n === 1 ? "its" : "their"} depths, volumes and lengths along z are in slices (1 µm per slice was assumed), not micrometres, and lengths and areas in the image plane are in µm.`;
    const said = noPixelSize(lacksZ(notes));
    // a note naming the z axis ("no z/y/x calibration"): depths too are in slices, not micrometres
    return `${FilesAndBlanks(n, blanks)} recorded no ${said.lacks}; ${n === 1 ? "its" : "their"} ${said.measures} are in ${said.unit} (1 µm per ${said.per} was assumed), not micrometres.`;
  },
  pixel_size_given: (n, _, __, notes) => {
    const what = givenWhat(notes);
    const gave = what.length === 1 && what[0] === "z-step" ? "z-step" : "size";
    return `${Files(n)} recorded no ${what.join(" or ")} and ${was(n)} measured with the ${gave} given for the run${givenSize(notes) ? ` (${givenSize(notes)})` : ""}.`;
  },
  time_points: (n, texts) => `${Files(n)} ${was(n)} ${n === 1 ? "a time-lapse" : "time-lapses"}; ${maxOverTime(texts) ? "the maximum over time at every voxel" : "only the first time point"} was measured.`,
  index_axis: (n) => `${Files(n)} held several positions or steps; only the first was read.`,
  read_as_2d: (n) => `${Files(n)} could not be read as a stack, so ${n === 1 ? "it was" : "each was"} read as one 2D image.`,
  channel_position: (n) => `In ${count(n, "file", undefined, true)}, no channel name showed which channel to measure, so it was taken by position.`,
  channel_by_elimination: (n) => `In ${count(n, "file", undefined, true)}, no channel name showed which channel to measure, so the one channel that is no nuclear stain or transmitted light was measured.`,
  series_as_samples: (n) => `${Files(n, "multi-image")} held several images (series, scenes or positions); each image was measured as a sample.`,
  size_limit: (n, _texts, _blanks, notes) => {
    const inSample = sizeLimitInSample(notes);
    // a limit in µm is the same size at any magnification: what it removed was signal in pieces smaller than that (r40 HV-B)
    if (inSample) return `In ${count(n, "file", undefined, true)}, the minimum object size (${inSample}) removed most of the segmented signal, which there lay in pieces smaller than that.`;
    return `In ${count(n, "file", undefined, true)}, the minimum object size (counted in pixels, not micrometres) removed most of the segmented signal; at a low magnification a whole cell can be fewer pixels than the limit.`;
  },
  um_in_pixels: (n, _texts, _blanks, notes) => {
    const said = umClauses(notes, (labels, per, size) => `the settings given in µm (${labels}) were applied with 1 µm per ${per} assumed, not measured in the sample${size ? `; ${size}` : ""}`);
    return `In ${count(n, "file", undefined, true)} with no ${umAssumed(notes).lacks}, ${said.join("; ")}.`;
  },
  saturated: (n) => `${Files(n)} had saturated pixels (at the largest value of the data type), so the brightest intensities are clipped.`,
  nan: (n) => `${Files(n)} held voxels that are not a number (masked, or outside a registered field); they were left out of intensity profiles and counted as background where the signal was segmented.`,
  negative: (n, texts) => (texts.some((t) => /set to 0/.test(t)) ? `In ${files(n)}, values below zero (signed data) were set to 0 before the depth profiles were measured.` : `${Files(n)} held values below zero (signed data).`),
  no_contrast: (n) => `${Files(n)} held one value everywhere (no contrast).`,
  lossy: (n) => `${Files(n, "lossily compressed JPEG")} ${was(n)} measured; JPEG intensities are not those imaged.`,
  cropped: (n, _, __, notes) => `Uniform borders were cropped from ${files(n)} before measuring${mostCropped(notes)}.`,
  blanks_common_depth: (_, __, ___, notes) => `Blanks of different depths were averaged slice by slice over their common depth${commonDepth(notes)}.`,
  planes_unsaid: (n, texts, blanks) => `${FilesAndBlanks(n, blanks)} did not say whether ${n === 1 ? "its" : "their"} planes were z-slices or channels; nothing was chosen, so they were read as ${planesAs(texts)}.`,
  time_points_as_samples: (n) =>
    `The time points of ${n === 1 ? "one time-lapse file were" : `${n} time-lapse files were each`} counted as samples of one condition. They are repeated measures of one sample, but the tests treated them as independent (pseudo-replication), so their p-values are too small.`,
  time_points_as_conditions: (n) =>
    `${Files(n)} ${was(n)} measured at each time point, time being the condition; the same samples were in every condition, and the comparisons between time points did not pair them.`,
};

/** The Methods paragraph's sentences on the run's data, one per kind of note it knows. */
export function dataNoteSentences(config: unknown): string[] {
  return byKind(config).flatMap(({ code, n, blanks, texts, notes }) => (SENTENCE[code] ? [SENTENCE[code](n, texts, blanks, notes)] : []));
}
