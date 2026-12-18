// The one HTTP client for the FluoroStats API. Same-origin requests carry the
// launch cookie (set by /?token=…), so no token handling is needed here.

import { httpWords, statusLine } from "./httpWords";
import type {
  Analysis,
  AnalysisId,
  Planes,
  Command,
  DataAnswer,
  DataFolder,
  DepthOut,
  FileFormat,
  FolderSweep,
  RecordRepeat,
  Histogram,
  Job,
  JobIn,
  Listing,
  Manifest,
  Mesh,
  PreviewEstimate,
  PreviewOut,
  Problems,
  Roots,
  Run,
  StackHeader,
  StackMeta,
  Swatch,
  Sweep,
  Omnibus,
  Table,
  VolumeData,
  Axis,
  JobKind,
} from "./types";
import { takeTrendMin } from "@/lib/trendMin";
import { takeTestLimits } from "@/lib/omnibusMin";
import { takeSettingLabels } from "@/lib/flagWords";
import { takeVocabulary, type Vocabulary } from "@/lib/vocabulary";
import { applyConditionTokens } from "@/lib/conditionTokens";

/** A stack's (C, Z, Y, X) shape and (z, y, x) voxel size in µm: what the engine fits defaults to (`fit_defaults.Layout`). */
export type StackLayout = Pick<StackMeta, "shape" | "voxel_size_um">;

/** Settings fitted to stacks (`POST /api/fit`): the values, and with AUC windows each stack's depth of its last
    reference slice (by the values' surface slices), in the stacks' order. */
export interface Fitted {
  values: Record<string, unknown>;
  reference_um: number[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly problems: string[] = [],
    /** Why, when the engine names a reason of its own ("permission": the system would not let it read the folder). */
    readonly reason: string | null = null,
    /** The folder the refusal is about (the folder a run read, since moved: reason "inputs_moved"). */
    readonly folder: string | null = null,
    /** The new folders a repeat or re-run would write among the user's data (reason "data_folder"), to agree to by name. */
    readonly outputs: string[] = [],
    /** The HTTP status line ("500 Internal Server Error"): the detail behind a message the server gave no words for. */
    readonly statusLine: string = "",
  ) {
    super(message);
  }
}

/** The server's refusal to write into a folder the request reads its data from (dataguard.py): asked about, never forced. */
export const isDataFolderRefusal = (e: unknown): e is ApiError => e instanceof ApiError && e.reason === "data_folder";

const q = (params: Record<string, string | number | boolean | undefined | null>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) sp.set(k, String(v));
  return sp.toString();
};

/** Fired once per page when the server refuses this window (no or an old launch token). */
export const UNAUTHORIZED_EVENT = "fluorostats:unauthorized";
let signalled = false;

async function fail(res: Response): Promise<never> {
  if (res.status === 401 && !signalled) {
    signalled = true;
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  // the server's own words when it gave any; else what failed in a sentence, the status line kept as the detail
  let message = httpWords(res.status);
  let problems: string[] = [];
  let reason: string | null = null;
  let folder: string | null = null;
  let outputs: string[] = [];
  try {
    const body = await res.json();
    const detail = body?.detail;
    if (typeof detail === "string") message = detail;
    else if (typeof detail?.reason === "string") {
      reason = detail.reason;
      message = String(detail.message ?? message);
      folder = typeof detail.folder === "string" ? detail.folder : null;
      outputs = Array.isArray(detail.outputs) ? detail.outputs.filter((o: unknown): o is string => typeof o === "string") : [];
    } else if (detail?.problems) {
      problems = detail.problems;
      message = problems.join("\n");
    } else if (Array.isArray(detail)) message = detail.map((d) => d.msg).join("\n");
  } catch {
    /* not JSON */
  }
  // the status line is the detail of the sentence only: under the server's own words it would say less, twice (r3 L7)
  const said = message === httpWords(res.status) ? statusLine(res) : "";
  throw new ApiError(res.status, message, problems, reason, folder, outputs, said);
}

async function get<T>(path: string, params: Record<string, string | number | boolean | undefined | null> = {}, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api${path}?${q(params)}`, { credentials: "same-origin", signal });
  if (!res.ok) return fail(res);
  return res.json() as Promise<T>;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return fail(res);
  return res.json() as Promise<T>;
}

/** Asks the server to answer an expected refusal (HTTP 404 or 422) as HTTP 200 marked with this header, its status the
    header's value (`gui/refusals.py`): the browser then logs no failed request for what is no fault (r14 walk-3 L-q). */
const REFUSAL_HEADER = "X-Refusal-As-Answer";

/** A response to a request sent with `REFUSAL_HEADER`: its body, or the refusal it carries thrown as the error it is. */
async function answered<T>(res: Response): Promise<T> {
  if (!res.ok) return fail(res);
  const refused = res.headers.get(REFUSAL_HEADER);
  if (refused) return fail(new Response(await res.text(), { status: Number(refused) || 422 }));
  return res.json() as Promise<T>;
}

/** A preview, whose refusal (a stack the analysis cannot read) is expected: an answer, thrown as its refusal. */
const previewPost = async <T,>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> =>
  answered<T>(await fetch(`/api${path}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", [REFUSAL_HEADER]: "1", ...headers }, body: JSON.stringify(body) }));

/** One ask of a long request, sent with each time it is asked (`gui/asks.py`): asked again, the engine answers from the
    computation it made for it, never starting it again. */
const ASK_HEADER = "X-Fluorostats-Ask";
/** Asks of a long request in all: the desktop window (WebKit) gives up on one at 60 s, and a preview of a large stack can
    compute for minutes (HT-29 with the Dense nuclei preset: 3 min). */
const ASKS = 15;

/** A preview (`previewPost`) that may compute past the window's patience: asked again, under one ask id, while no answer
    comes at all (a request the window gave up on, `TypeError`); a refusal or an answer ends it. */
async function longPost<T>(path: string, body: unknown): Promise<T> {
  const ask = { [ASK_HEADER]: crypto.randomUUID() };
  for (let i = 1; ; i++) {
    try {
      return await previewPost<T>(path, body, ask);
    } catch (e) {
      if (!(e instanceof TypeError) || i >= ASKS) throw e;
    }
  }
}

/** A request whose refusal is expected (a stack's header that cannot be read; a run asked to write into its data, asked
    about first): an answer, thrown as its refusal, so the browser logs no failed request (r15 quant walk S4). */
const askGet = async <T,>(path: string, params: Record<string, string | number>): Promise<T> =>
  answered<T>(await fetch(`/api${path}?${q(params)}`, { credentials: "same-origin", headers: { [REFUSAL_HEADER]: "1" } }));

/** A folder's listing, whose refusal (a folder since moved: a recent one, a session's) is expected: thrown as its 404. */
const listing = async (path: string): Promise<Listing> => answered<Listing>(await fetch(`/api/files?${q({ path })}`, { credentials: "same-origin", headers: { [REFUSAL_HEADER]: "1" } }));

/** URL of an API image (plane, projection, overlay) for an <img> or texture. */
/** One counted object of a preview, under the pointer (`preview_objects.py` ObjectOut): µm on the stack, 1 µm per pixel on an uncalibrated axis. */
export interface PreviewObject {
  id: number;
  volume_um3: number | null; // a stack's object
  area_um2: number | null; // a 2D image's
  eq_diameter_um: number;
  centroid_um: [number, number, number]; // z, y, x
}

const imageUrl = (path: string, params: Record<string, string | number | boolean | undefined | null>) =>
  `/api${path}?${q(params)}`;

/** Bytes received so far, and the total when the server said it (Content-Length). */
type OnBytes = (loaded: number, total: number | null) => void;

/** A response's body, reporting progress while it streams in. */
export async function readBytes(res: Response, onProgress?: OnBytes): Promise<Uint8Array> {
  if (!onProgress || !res.body) return new Uint8Array(await res.arrayBuffer());
  const total = Number(res.headers.get("Content-Length")) || null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Where analyses compute (`backend.DEVICES`, pinned by tests/shared_names.json): auto (the GPU when there is one), the
    CPU, or the GPU. (Here, not in types.ts, which is at its size limit.) */
export const DEVICES = ["auto", "cpu", "gpu"] as const;
export type DeviceChoice = (typeof DEVICES)[number];

export interface Device {
  choice: DeviceChoice;
  /** The GPU found, by name; null without one. */
  gpu: string | null;
  /** The GPU's name, or that none was found. */
  message: string;
  /** What a GPU needs, in the engine's words (`backend.GPU_EXTRA`). */
  install: string;
}

export const api = {
  health: () => get<{ status: string; version: string; help: string }>("/health"),
  roots: () => get<Roots>("/roots"),
  /** The desktop app: make the folders the user chose (its Open dialog, a drop) readable; the roots after. */
  grantRoots: (paths: string[]) => post<Roots>("/roots/grant", { paths }),
  /** The desktop app: save remembered values (null removes one) in the engine's prefs file. */
  savePrefs: (changes: Record<string, string | null>) => post<unknown>("/prefs", changes),
  /** The device analyses compute on (Settings) and the GPU this machine has, if any (gui/device.py). */
  device: () => get<Device>("/device"),
  setDevice: (choice: DeviceChoice) => post<Device>("/device", { choice }),
  files: (path: string) => listing(path),
  /** The dataset folder of the stack at `path`, by the engine's one rule (gui/datasets.py). */
  dataset: (path: string) => get<{ path: string }>("/dataset", { path }),
  /** Whether a run kept in the folder at `path` would ask first, and why (the data guard, gui/dataguard.py). */
  dataFolder: (path: string) => get<DataFolder>("/data-folder", { path }),
  formats: () => get<FileFormat[]>("/formats"),

  meta: (path: string) => askGet<StackMeta>("/stack/meta", { path }),
  /** `values` with the defaults that suit one scale of stack fitted to these stacks, as the command line fits them
      (`fit_defaults.fitted`; the settings in `given` kept as set), and each stack's depth of its last reference slice. */
  fit: (values: Record<string, unknown>, stacks: readonly StackLayout[], given: readonly string[]) => post<Fitted>("/fit", { values, stacks, given }),
  /** Whether each stack can be read, and how it was imaged, from its file header alone (seconds for hundreds). */
  stackHeaders: (paths: readonly string[]) => post<StackHeader[]>("/stack/headers", { paths }),
  /** What the unlabelled planes of these files are: every later read of them takes it. */
  answerPlanes: (paths: readonly string[], planes: Planes) => post<{ paths: string[]; planes: Planes }>("/stack/planes", { paths, planes }),
  histogram: (path: string, channel: number) => askGet<Histogram>("/stack/histogram", { path, channel }),
  planeUrl: (path: string, channel: number, axis: Axis, index: number) =>
    imageUrl("/stack/plane", { path, channel, axis, index }),
  /** The maximum projection; `maxDim` (a thumbnail) caps its longer side. */
  mipUrl: (path: string, channel: number, axis: Axis, maxDim?: number) =>
    imageUrl("/stack/mip", { path, channel, axis, max_dim: maxDim }),
  /** A stack's small picture: its plane with the most contrast, as Explore draws planes, its longer side at most `maxDim`. */
  thumbUrl: (path: string, channel: number, maxDim: number) => imageUrl("/stack/thumb", { path, channel, max_dim: maxDim }),
  /** Every channel side by side, for a picture painted in the stage's colours (lib/thumbPicture); a PNG (a saved figure,
      whose colour planes are no dyes) as its one grey plane, never its red, green and blue painted as channels (r12 walk-2 L15):
      the plane of its brightest colour, so a green-only picture is not drawn from its empty red (r31 real-data F3). */
  pictureUrl: (path: string, maxDim: number) => imageUrl("/stack/thumb", { path, max_dim: maxDim, ...(/\.png$/i.test(path) ? { brightest: true } : { all_channels: true }) }),
  /** One channel's 8-bit volume; `onProgress` hears the bytes as they arrive. */
  async volume(path: string, channel: number, maxDim?: number, onProgress?: OnBytes): Promise<VolumeData> {
    const res = await fetch(`/api/stack/volume?${q({ path, channel, max_dim: maxDim })}`, { credentials: "same-origin" });
    if (!res.ok) return fail(res);
    const shape = res.headers.get("X-Shape")!.split(",").map(Number) as [number, number, number];
    const spacing = res.headers.get("X-Spacing-Um")!.split(",").map(Number) as [number, number, number];
    return { data: await readBytes(res, onProgress), shape, spacing_um: spacing };
  },

  // the test limits every view reads (`lib/trendMin`, `lib/omnibusMin`) are the ones the catalog serves, and the name
  // vocabularies (`lib/vocabulary`) the package's files hold now; a vocabulary not served keeps the built-in copy
  analyses: () =>
    Promise.all([get<Analysis[]>("/analyses"), get<Vocabulary>("/vocabulary").catch(() => null)]).then(([all, vocabulary]) => {
      takeTrendMin(all);
      takeTestLimits(all);
      takeSettingLabels(all);
      if (vocabulary?.dyes && vocabulary.blank_words && vocabulary.units && vocabulary.measures) {
        takeVocabulary(vocabulary);
        // the palette the engine's figures draw from now, on the board too
        if (vocabulary.condition_colors) applyConditionTokens(document.documentElement);
      }
      return all;
    }),
  commands: () => get<Command[]>("/commands"),
  palette: () => get<Swatch[]>("/palette"),
  /** A live preview: `DepthOut` for depth, `PreviewOut` (what was found) otherwise. */
  preview: (id: AnalysisId, body: Record<string, unknown>) => longPost<PreviewOut | DepthOut>(`/preview/${id}`, body),
  /** The preset the stack looks made for (`preset_hint`), or null; a stack that cannot be read is a refusal, thrown. */
  presetHint: (body: Record<string, unknown>) => longPost<{ preset: string | null; seconds: number }>("/preview/preset-hint", body),
  /** Why a depth run with these settings and blanks would skip the stack, or null (`preview.check_depth`). */
  checkDepth: (body: Record<string, unknown>) => longPost<{ problem: string | null }>("/preview/depth/check", body),
  /** What a preview of `kind` on the stack would need; null for an analysis whose previews are light. A stack that cannot be
      read is an expected refusal, answered and thrown (r31 real-data G-3). */
  previewEstimate: (kind: AnalysisId, path: string, downsampleXy?: number) =>
    longPost<PreviewEstimate | null>("/preview/estimate", { kind, path, ...(downsampleXy !== undefined && { downsample_xy: downsampleXy }) }),
  overlayUrl: (id: string, axis: Axis, index: number) => imageUrl(`/preview/${id}/overlay`, { axis, index }),
  /** The objects a preview counted on one plane, each in its ink. */
  objectsOverlayUrl: (id: string, axis: Axis, index: number) => imageUrl(`/preview/${id}/objects-overlay`, { axis, index }),
  /** The counted object at a stack voxel, or null where there is none. */
  previewObject: (id: string, z: number, y: number, x: number, signal?: AbortSignal) => get<PreviewObject | null>(`/preview/${id}/object`, { z, y, x }, signal),
  /** The counted objects as a label image (TIFF), as a run's `--save-labels` writes it. */
  labelsTifUrl: (id: string) => `/api/preview/${id}/labels.tif`,
  /** The surface of what a preview found, of one class of it (`label`: 1 live, 2 dead), or of the objects it counted, each vertex with its object's ink. */
  async mesh(id: string, maxVertices = 400_000, label: number | null = null, objects = false): Promise<Mesh> {
    const res = await fetch(`/api/preview/${id}/mesh?${q({ max_vertices: maxVertices, ...(label !== null && { label }), ...(objects && { objects }) })}`, { credentials: "same-origin" });
    if (!res.ok) return fail(res);
    const buf = await res.arrayBuffer();
    const [nv, nf] = new Uint32Array(buf, 0, 2) as unknown as [number, number];
    const faces = 8 + nv * 12;
    return {
      positions: new Float32Array(buf, 8, nv * 3),
      indices: new Uint32Array(buf, faces, nf * 3),
      ...(objects && { inks: new Uint8Array(buf, faces + nf * 12, nv) }),
    };
  },

  validateManifest: (kind: JobKind, manifest: Manifest) => post<Problems>("/manifests/validate", { kind, manifest }),
  /** `confirm_output`: the folder the user agreed to save into although the experiment reads its stacks from there. */
  saveManifest: (kind: JobKind, manifest: Manifest, path: string, confirm_output: string | null = null) =>
    post<{ path: string }>("/manifests/save", { kind, manifest, path, confirm_output }),
  loadManifest: (path: string) => get<{ path: string; manifest: Manifest }>("/manifests/load", { path }),

  /** The groups of `paths` that are one stack: links to one file, or byte-identical copies. */
  pooled: (conditions: { name: string; paths: string[] }[]) => post<{ condition: string; folders: { name: string; paths: string[] }[] }[]>("/conditions/pooled", { conditions }),
  duplicates: (paths: readonly string[]) => post<{ paths: string[]; how: "link" | "copy" }[]>("/files/duplicates", { paths }),
  /** The fields among `paths` saved one file per channel, each its files in channel order: a run refuses them. */
  channelFiles: (paths: readonly string[]) => post<{ paths: string[] }[]>("/files/channels", { paths }),

  jobs: () => get<Job[]>("/jobs"),
  job: (id: string) => get<Job>(`/jobs/${id}`),
  submitJob: (body: JobIn) => previewPost<Job>("/jobs", body),
  cancelJob: (id: string) => post<Job>(`/jobs/${id}/cancel`, {}),
  /** Repeat a run at other values of one setting (numbers, choices, or folders for `input_dir`): one linked run per value, each then scored as the run was when `score`. */
  /** Repeat job `id` at each of `values` of one setting, reading `input` when the folder it read moved. */
  startSweep: (id: string, setting: string, values: (number | string)[], score = false, input?: string, answer: DataAnswer = {}) =>
    post<Job[]>(`/jobs/${id}/sweep`, { setting, values, score, ...(input && { input_dir: input }), ...answer }),
  /** Run a job again without the stacks it could not measure (each by condition and file name, as failures.csv names them), with `settings` changed (e.g. saving its objects). */
  rerunJob: (id: string, skip: { condition: string; file: string }[], settings: Record<string, unknown> = {}, inputDir?: string, answer: DataAnswer = {}) =>
    post<Job>(`/jobs/${id}/rerun`, { skip, settings, input_dir: inputDir, ...answer }),
  sweep: (path: string, order: string[] | null) => post<Sweep>("/sweep", { path, order }),
  /** Whether job `id` can be repeated on other folders, and whether what it read is still there (`input`: where its folder is now). */
  sweepFolder: (id: string, input?: string) => get<FolderSweep>(`/jobs/${id}/sweep/folder`, input ? { input } : undefined),
  /** Why the run (job `job`, else the one in `path`) would not be repeated at `values` of `setting`, asked as they are typed; null when it would. */
  checkSweep: (run: { job?: string; path?: string }, setting: string, values: readonly number[]) => post<{ problem: string | null }>("/sweep/check", { ...run, setting, values }).then((r) => r.problem),
  /** Whether the run in `path`, which no job ran (a folder opened from disk), can be repeated from its record. */
  recordRepeat: (path: string, input?: string) => get<RecordRepeat>("/run/repeat", input ? { path, input } : { path }),
  /** Repeat the run in `path`, which no job ran, as `startSweep` does: each repeat among FluoroStats's runs, reading `input` when its folder moved. */
  startRecordSweep: (path: string, setting: string, values: (number | string)[], score = false, input?: string) => post<Job[]>("/run/sweep", { path, setting, values, score, ...(input && { input_dir: input }) }),
  /** Each measure's Kruskal–Wallis test across its conditions, from the values a board shows. */
  omnibus: (measures: { measure: string; groups: (number | null)[][] }[]) => post<Omnibus[]>("/stats/omnibus", { measures }),
  jobLog: (id: string, offset = 0) => get<{ text: string; offset: number }>(`/jobs/${id}/log`, { offset }),
  /** Server-sent events for a job: `log` (text) and `job` (state) until it ends. */
  jobEvents: (id: string) => new EventSource(`/api/jobs/${id}/events`, { withCredentials: true }),

  /** A folder read as a run; a folder with no run record (a script's tables) is asked about, so it answers 404 without a failed request. */
  run: (path: string) => askGet<Run>("/run", { path }),
  /** A run table, its rows capped at `maxRows` (default: the server's cap; 0: every row) with its `total`. */
  table: (path: string, maxRows?: number) => get<Table>("/run/table", { path, max_rows: maxRows }),
  rawUrl: (path: string, download = false) => imageUrl("/raw", { path, download }),
  /** An image shrunk to at most `maxDim` pixels a side, in colour: what a list of figures draws, not each whole file. */
  rawSmallUrl: (path: string, maxDim: number) => imageUrl("/raw", { path, max_dim: maxDim }),
  /** Every file of a run folder as one .zip download. */
  /** A run folder as one .zip: `name` (the file it saves as) names the folder inside too. */
  runZipUrl: (path: string, name: string) => imageUrl("/run/zip", { path, name }),
};
