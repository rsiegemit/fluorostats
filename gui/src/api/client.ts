// The one HTTP client for the FluoroStats API. Same-origin requests carry the
// launch cookie (set by /?token=…), so no token handling is needed here.

import type {
  Analysis,
  DepthOut,
  Histogram,
  Job,
  JobIn,
  Listing,
  Manifest,
  Mesh,
  PreviewOut,
  Problems,
  Profile,
  Roots,
  Run,
  StackMeta,
  Table,
  VolumeData,
  Axis,
  JobKind,
} from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly problems: string[] = [],
  ) {
    super(message);
  }
}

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
  let message = `${res.status} ${res.statusText}`;
  let problems: string[] = [];
  try {
    const body = await res.json();
    const detail = body?.detail;
    if (typeof detail === "string") message = detail;
    else if (detail?.problems) {
      problems = detail.problems;
      message = problems.join("\n");
    } else if (Array.isArray(detail)) message = detail.map((d) => d.msg).join("\n");
  } catch {
    /* not JSON */
  }
  throw new ApiError(res.status, message, problems);
}

async function get<T>(path: string, params: Record<string, string | number | boolean | undefined | null> = {}): Promise<T> {
  const res = await fetch(`/api${path}?${q(params)}`, { credentials: "same-origin" });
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

/** URL of an API image (plane, projection, overlay) for an <img> or texture. */
export const imageUrl = (path: string, params: Record<string, string | number | boolean | undefined | null>) =>
  `/api${path}?${q(params)}`;

export const api = {
  health: () => get<{ status: string; version: string }>("/health"),
  roots: () => get<Roots>("/roots"),
  files: (path: string) => get<Listing>("/files", { path }),

  meta: (path: string) => get<StackMeta>("/stack/meta", { path }),
  histogram: (path: string, channel: number) => get<Histogram>("/stack/histogram", { path, channel }),
  profile: (path: string, channel: number) => get<Profile>("/stack/profile", { path, channel }),
  planeUrl: (path: string, channel: number, axis: Axis, index: number) =>
    imageUrl("/stack/plane", { path, channel, axis, index }),
  mipUrl: (path: string, channel: number, axis: Axis) => imageUrl("/stack/mip", { path, channel, axis }),
  async volume(path: string, channel: number, maxDim = 256): Promise<VolumeData> {
    const res = await fetch(`/api/stack/volume?${q({ path, channel, max_dim: maxDim })}`, { credentials: "same-origin" });
    if (!res.ok) return fail(res);
    const shape = res.headers.get("X-Shape")!.split(",").map(Number) as [number, number, number];
    const spacing = res.headers.get("X-Spacing-Um")!.split(",").map(Number) as [number, number, number];
    return { data: new Uint8Array(await res.arrayBuffer()), shape, spacing_um: spacing };
  },

  analyses: () => get<Analysis[]>("/analyses"),
  previewQuant3d: (body: Record<string, unknown>) => post<PreviewOut>("/preview/quant3d", body),
  previewDomains: (body: Record<string, unknown>) => post<PreviewOut>("/preview/domains", body),
  previewDepth: (body: Record<string, unknown>) => post<DepthOut>("/preview/depth", body),
  overlayUrl: (id: string, axis: Axis, index: number) => imageUrl(`/preview/${id}/overlay`, { axis, index }),
  async mesh(id: string, maxVertices = 400_000): Promise<Mesh> {
    const res = await fetch(`/api/preview/${id}/mesh?${q({ max_vertices: maxVertices })}`, { credentials: "same-origin" });
    if (!res.ok) return fail(res);
    const buf = await res.arrayBuffer();
    const [nv, nf] = new Uint32Array(buf, 0, 2) as unknown as [number, number];
    return {
      positions: new Float32Array(buf, 8, nv * 3),
      indices: new Uint32Array(buf, 8 + nv * 12, nf * 3),
    };
  },

  validateManifest: (kind: JobKind, manifest: Manifest) => post<Problems>("/manifests/validate", { kind, manifest }),
  saveManifest: (kind: JobKind, manifest: Manifest, path: string) =>
    post<{ path: string }>("/manifests/save", { kind, manifest, path }),
  loadManifest: (path: string) => get<{ path: string; manifest: Manifest }>("/manifests/load", { path }),

  jobs: () => get<Job[]>("/jobs"),
  job: (id: string) => get<Job>(`/jobs/${id}`),
  submitJob: (body: JobIn) => post<Job>("/jobs", body),
  cancelJob: (id: string) => post<Job>(`/jobs/${id}/cancel`, {}),
  jobLog: (id: string, offset = 0) => get<{ text: string; offset: number }>(`/jobs/${id}/log`, { offset }),
  /** Server-sent events for a job: `log` (text) and `job` (state) until it ends. */
  jobEvents: (id: string) => new EventSource(`/api/jobs/${id}/events`, { withCredentials: true }),

  run: (path: string) => get<Run>("/run", { path }),
  table: (path: string, maxRows = 5000) => get<Table>("/run/table", { path, max_rows: maxRows }),
  rawUrl: (path: string, download = false) => imageUrl("/raw", { path, download }),
};
