// Release regressions of the experiment's start line (the buttons and the draft it offers), found in review rounds 9-11:
// the experiment follows the dataset open now and never a library around it (the home folder, a root of datasets,
// the folder above a flat dataset, or a parent of several datasets), a dataset that is itself a root or a granted
// folder is filled and has its own draft offered, and no other dataset's draft is ever offered.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Entry, EntryKind, Listing, Roots } from "@/api/types";
import { useApp } from "@/app/store";
import { DRAFTS_KEY } from "./savedDrafts";
import { StartPanel } from "./StartPanel";
import type { Draft } from "./draft";

const { api, prefs } = vi.hoisted(() => ({ api: { roots: vi.fn(), files: vi.fn(), dataset: vi.fn(), stackHeaders: vi.fn().mockResolvedValue([]) }, prefs: { load: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));
vi.mock("@/lib/host/prefsStorage", async (orig) => ({ ...(await orig<typeof import("@/lib/host/prefsStorage")>()), loadPrefs: prefs.load, sendPrefs: vi.fn() }));

const entry = (dir: string, name: string, kind: EntryKind): Entry => ({ name, path: `${dir}/${name}`, kind, size: 1, modified: 0, format: kind === "volume" ? "tif" : null, reader_missing: null });
/** A listing of `dir` holding stacks `volumes` and folders `folders`. */
const listing = (dir: string, volumes: string[], folders: string[] = []): Listing => ({
  path: dir,
  parent: dir.slice(0, dir.lastIndexOf("/")) || null,
  entries: [...folders.map((f) => entry(dir, f, "folder")), ...volumes.map((v) => entry(dir, v, "volume"))],
});

// a lab's library: two flat datasets (conditions in the file names), a dataset of condition folders, and a folder of papers
const LAB = "/srv/lab";
const FILES: Record<string, Listing> = {
  [LAB]: listing(LAB, [], ["Cells", "Series", "Gels"]),
  [`${LAB}/Cells`]: listing(`${LAB}/Cells`, ["Day 1 (1).tif", "Day 1 (2).tif", "Day 5 (1).tif", "Day 5 (2).tif"]),
  [`${LAB}/Series`]: listing(`${LAB}/Series`, ["4h_1.tif", "4h_2.tif", "12h_1.tif", "12h_2.tif"]),
  [`${LAB}/Gels`]: listing(`${LAB}/Gels`, [], ["Control", "Treated"]),
  [`${LAB}/Gels/Control`]: listing(`${LAB}/Gels/Control`, ["c1.tif", "c2.tif"]),
  [`${LAB}/Gels/Treated`]: listing(`${LAB}/Gels/Treated`, ["t1.tif", "t2.tif"]),
};

/** A saved draft of `folder`, as the engine keeps it. */
const saved = (folder: string, savedAt: number) => {
  const draft: Draft = {
    folder,
    control: null,
    conditions: [{ id: "c1", name: "A", color: 0, blanks: [], stacks: [{ id: "s1", path: `${folder}/a1.tif`, label: null, role: "primary", suggestion: null }] }],
  };
  return { savedAt, kept: { draft } };
};

const stackOf = (path: string) => useApp.getState().openStack(path);

function start(props: Partial<Parameters<typeof StartPanel>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <StartPanel startFolder={null} tunedOn={null} onFill={vi.fn()} onEmpty={vi.fn()} onContinue={vi.fn()} usesBlanks={false} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The dataset folder the engine names for each stack: the nearest folder of alike conditions (gui/datasets.py). */
const engineSays = (rule: (stack: string) => string) => api.dataset.mockImplementation(async (p: string) => ({ path: rule(p) }));

beforeEach(() => {
  api.roots.mockResolvedValue({ roots: [LAB], workdir: "/work" } satisfies Roots);
  api.files.mockImplementation(async (p: string) => FILES[p] ?? listing(p, []));
  engineSays((p) => p.slice(0, p.lastIndexOf("/")));
  prefs.load.mockResolvedValue({});
  useApp.setState({ stackPath: null, folderPath: null });
});
afterEach(() => vi.clearAllMocks());

/** Let every listing and saved-draft read the panel asked for finish, so an absent button is absent for good. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));
const fillButtons = () => screen.getAllByRole("button").map((b) => b.textContent).filter((t) => t?.startsWith("Fill from "));

describe("the start line follows the dataset open now", () => {
  it("fills from the open flat dataset, never from the library folder above it (the first button once said Downloads)", async () => {
    // Regression (r9 H2): the folder above held two datasets as 'conditions', so it was offered, and its draft became the experiment
    stackOf(`${LAB}/Cells/Day 1 (1).tif`);
    useApp.setState({ folderPath: `${LAB}/Cells` });
    start();
    expect(await screen.findByRole("button", { name: "Fill from Cells" })).toBeInTheDocument();
    // the stack's dataset is the engine's (cycle lib #9): asked once, and the buttons follow its answer
    await waitFor(() => expect(api.dataset).toHaveBeenCalledWith(`${LAB}/Cells/Day 1 (1).tif`));
    expect(fillButtons()).toEqual(["Fill from a folder", "Fill from Cells"]);
    await settle();
    expect(screen.queryByRole("button", { name: "Fill from lab" })).toBeNull();
  });

  it("fills from the open dataset on arrival from Set up the experiment, once (r13 walk-1 M-g)", async () => {
    stackOf(`${LAB}/Cells/Day 1 (1).tif`);
    useApp.setState({ folderPath: `${LAB}/Cells`, fillOnArrival: true });
    const onFill = vi.fn();
    start({ onFill });
    await waitFor(() => expect(onFill).toHaveBeenCalledWith(`${LAB}/Cells`));
    await settle();
    expect(onFill).toHaveBeenCalledTimes(1);
    expect(useApp.getState().fillOnArrival).toBe(false);
  });

  it("offers the buttons and fills nothing when reached by its tab", async () => {
    stackOf(`${LAB}/Cells/Day 1 (1).tif`);
    useApp.setState({ folderPath: `${LAB}/Cells`, fillOnArrival: false });
    const onFill = vi.fn();
    start({ onFill });
    expect(await screen.findByRole("button", { name: "Fill from Cells" })).toBeInTheDocument();
    await settle();
    expect(onFill).not.toHaveBeenCalled();
  });

  it("fills from the dataset open, not the one the settings were tuned on", async () => {
    // Regression (r9 H1): Experiment kept offering the previous dataset's fill
    stackOf(`${LAB}/Cells/Day 1 (1).tif`);
    useApp.setState({ folderPath: `${LAB}/Cells` });
    start({ tunedOn: `${LAB}/Series/4h_1.tif` });
    expect(await screen.findByRole("button", { name: "Fill from Cells" })).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole("button", { name: "Fill from Series" })).toBeNull();
  });

  it("fills from the nearest folder of alike conditions, never the folder above that holds several datasets", async () => {
    // Regression (r10 ood H1): "Fill from layouts" merged two unrelated datasets in one click; the engine names the dataset
    stackOf(`${LAB}/Gels/Control/c1.tif`);
    useApp.setState({ folderPath: `${LAB}/Gels/Control` });
    engineSays((p) => (p.startsWith(`${LAB}/Gels/`) ? `${LAB}/Gels` : p.slice(0, p.lastIndexOf("/"))));
    start();
    expect(await screen.findByRole("button", { name: "Fill from Gels" })).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole("button", { name: "Fill from lab" })).toBeNull();
  });

  it("fills from a flat dataset's own folder when the folder above holds several datasets", async () => {
    // Regression (r10 ood H1): the stack's grandparent was taken for its dataset, so "Fill from layouts" merged two datasets
    const layouts = `${LAB}/layouts`;
    api.files.mockImplementation(
      async (p: string) =>
        ({
          [LAB]: listing(LAB, [], ["layouts"]),
          [layouts]: listing(layouts, [], ["csv_sidecar", "flat_in_filename"]),
          [`${layouts}/csv_sidecar`]: listing(`${layouts}/csv_sidecar`, ["img001.tif", "img002.tif"]),
          [`${layouts}/flat_in_filename`]: listing(`${layouts}/flat_in_filename`, ["wt_rep1.tif", "ko_rep1.tif"]),
        })[p] ?? listing(p, []),
    );
    stackOf(`${layouts}/csv_sidecar/img001.tif`);
    useApp.setState({ folderPath: `${layouts}/csv_sidecar` });
    start();
    expect(await screen.findByRole("button", { name: "Fill from csv_sidecar" })).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole("button", { name: "Fill from layouts" })).toBeNull();
  });
});

describe("a dataset that is itself a root or a granted folder", () => {
  it("is filled from, though it is a root (a browser launched on the dataset itself)", async () => {
    // Regression (r10 walk H1, N1, H1): every root counted as a library, so the dataset was never offered
    const dataset = "/srv/Injection";
    api.roots.mockResolvedValue({ roots: [dataset], workdir: "/work" } satisfies Roots);
    api.files.mockImplementation(async (p: string) => ({ [dataset]: listing(dataset, [], ["Control", "Treated"]), [`${dataset}/Control`]: listing(`${dataset}/Control`, ["c1.tif"]), [`${dataset}/Treated`]: listing(`${dataset}/Treated`, ["t1.tif"]) })[p] ?? listing(p, []));
    engineSays(() => dataset);
    stackOf(`${dataset}/Control/c1.tif`);
    useApp.setState({ folderPath: `${dataset}/Control` });
    start();
    expect(await screen.findByRole("button", { name: "Fill from Injection" })).toBeInTheDocument();
  });

  it("is filled from when the user opened it as a folder in the desktop app (granted), though it is a root", async () => {
    const dataset = "/Volumes/usb/Study";
    api.roots.mockResolvedValue({ roots: ["/Users/me", dataset], granted: [dataset], workdir: "/work" } satisfies Roots);
    api.files.mockImplementation(async (p: string) => ({ [dataset]: listing(dataset, [], ["A", "B"]), [`${dataset}/A`]: listing(`${dataset}/A`, ["a1.tif"]), [`${dataset}/B`]: listing(`${dataset}/B`, ["b1.tif"]) })[p] ?? listing(p, []));
    engineSays(() => dataset);
    stackOf(`${dataset}/A/a1.tif`);
    useApp.setState({ folderPath: dataset });
    start();
    expect(await screen.findByRole("button", { name: "Fill from Study" })).toBeInTheDocument();
  });

  it("has its draft offered when no dataset is open yet, the folder being one the user opened (granted)", async () => {
    // Regression (r10 walk N1): "never offer drafts of a library folder" took every root, so the app's next launch never found it
    const dataset = "/Volumes/usb/Study";
    api.roots.mockResolvedValue({ roots: ["/Users/me", dataset], granted: [dataset], workdir: "/work" } satisfies Roots);
    prefs.load.mockResolvedValue({ [DRAFTS_KEY]: JSON.stringify({ [dataset]: saved(dataset, 1) }) });
    start();
    expect(await screen.findByText(/You were setting up an experiment on Study \(1 condition, 1 stack\)/)).toBeInTheDocument();
  });

  it("has the latest draft offered in a fresh window, though the pickers start in another dataset (r12)", async () => {
    // Regression: the first root the pickers start in was taken for the dataset at hand, so no draft was offered
    const study = "/Volumes/usb/Study";
    const other = "/Volumes/usb/Other";
    api.roots.mockResolvedValue({ roots: [other, study], granted: [other, study], workdir: "/work" } satisfies Roots);
    prefs.load.mockResolvedValue({ [DRAFTS_KEY]: JSON.stringify({ [study]: saved(study, 1) }) });
    start({ startFolder: other });
    expect(await screen.findByText(/You were setting up an experiment on Study \(1 condition, 1 stack\)/)).toBeInTheDocument();
  });

  it("has its own draft offered to continue", async () => {
    // Regression (r10 walk N1): a root's draft could never be offered, and a stale condition's was offered instead
    const dataset = "/srv/Injection";
    api.roots.mockResolvedValue({ roots: [dataset], workdir: "/work" } satisfies Roots);
    engineSays(() => dataset);
    prefs.load.mockResolvedValue({ [DRAFTS_KEY]: JSON.stringify({ [dataset]: saved(dataset, 1), [`${LAB}/Series`]: saved(`${LAB}/Series`, 2) }) });
    stackOf(`${dataset}/Control/c1.tif`);
    useApp.setState({ folderPath: dataset });
    start();
    expect(await screen.findByText(/You were setting up an experiment on Injection \(1 condition, 1 stack\)/)).toBeInTheDocument();
    await settle();
    expect(screen.queryByText(/on Series/)).toBeNull();
  });
});

describe("the experiment offered to continue", () => {
  const open = () => {
    stackOf(`${LAB}/Cells/Day 1 (1).tif`);
    useApp.setState({ folderPath: `${LAB}/Cells` });
  };

  it("is the open dataset's own, never a newer one of another dataset", async () => {
    // Regression (r9 ood H4, r9 desktop H1): one click loaded another dataset's conditions
    prefs.load.mockResolvedValue({ [DRAFTS_KEY]: JSON.stringify({ [`${LAB}/Series`]: saved(`${LAB}/Series`, 9), [`${LAB}/Cells`]: saved(`${LAB}/Cells`, 1) }) });
    open();
    start();
    expect(await screen.findByText(/You were setting up an experiment on Cells/)).toBeInTheDocument();
    await settle();
    expect(screen.queryByText(/on Series/)).toBeNull();
  });

  it("is nothing when only another dataset has one", async () => {
    prefs.load.mockResolvedValue({ [DRAFTS_KEY]: JSON.stringify({ [`${LAB}/Series`]: saved(`${LAB}/Series`, 9) }) });
    open();
    start();
    await screen.findByRole("button", { name: "Fill from Cells" });
    await waitFor(() => expect(prefs.load).toHaveBeenCalled());
    await settle();
    expect(screen.queryByText(/You were setting up an experiment/)).toBeNull();
  });

  it("is never one of a library folder (the draft that filled a whole folder of datasets)", async () => {
    // Regression (r9 walk H2): a draft of the library root became "the experiment offered after a restart"
    prefs.load.mockResolvedValue({ [DRAFTS_KEY]: JSON.stringify({ [LAB]: saved(LAB, 9), [`${LAB}/Cells`]: saved(`${LAB}/Cells`, 1) }) });
    open();
    start();
    expect(await screen.findByText(/You were setting up an experiment on Cells/)).toBeInTheDocument();
    await settle();
    expect(screen.queryByText(/on lab/)).toBeNull();
  });
});
