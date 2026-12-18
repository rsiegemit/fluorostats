import { useEffect, useState } from "react";
import { ChartColumn, Folder, FolderOpen } from "lucide-react";
import { ICON_LG, ICON_XL } from "@/components/icon";
import { elidedPath } from "@/components/PathValue";
import { api } from "@/api/client";
import { useQueries } from "@tanstack/react-query";
import { keys, useDataset, useFiles, useJobs, useRoots } from "@/api/hooks";
import type { Entry } from "@/api/types";
import { Button, Tooltip } from "@/components";
import { useApp } from "@/app/store";
import { basename, dirname, fileStem } from "@/lib/format";
import { focusStageNext } from "@/lib/stageFocus";
import { SHORTCUTS } from "@/lib/shortcuts";
import { safeLocalStorage } from "@/lib/storage";
import { THUMB_SIZE, requestThumb, useThumbFailed, useThumbPending, useThumbs } from "@/lib/thumbs";
import { datasetName } from "@/lib/runName";
import { contentsText, isResultsFolder } from "./stackModel";
import { byDataset, recentCards, type RecentCard } from "./recentModel";
import { RecentRuns } from "@/features/results/RecentRuns";
import { host } from "@/lib/host";
import s from "./RecentScreen.module.css";
import { DATASET_LAYOUT, READABLE_FOLDERS } from "@/lib/copy";
import { middleTruncate } from "@/lib/distinctNames";
import { looksLikeBlank } from "@/lib/names";
import { readRecent } from "@/lib/recent";
import { folderStacks } from "@/lib/stacks";

const STACKS_SHOWN = 6;

/** Ask for the pictures of `paths` not drawn yet (one stack read each, at most once). */
function useThumbsOf(paths: readonly string[]) {
  const wanted = paths.join("\n");
  useEffect(() => wanted.split("\n").filter(Boolean).forEach((p) => requestThumb(p, api.pictureUrl(p, 2 * THUMB_SIZE))), [wanted]);
}

/** A stack opened recently: its picture, name and folder; one that could not be read says so. */
function RecentStack({ path, thumb, onOpen }: { path: string; thumb: string | undefined; onOpen: () => void }) {
  const unreadable = useThumbFailed(path);
  // its dataset by the engine's rule: a stack straight in its dataset's folder names the dataset alone, one in a
  // condition's folder "dataset › condition"; the folder above until the engine has answered
  const dataset = useDataset(path).data?.path ?? dirname(dirname(path));
  const where = dataset === dirname(path) ? datasetName(dataset) : `${datasetName(dataset)} › ${basename(dirname(path))}`;
  return (
    <button type="button" className={s.stack} title={elidedPath(path, true)} onClick={onOpen}>
      <span className={s.stackThumb}>{thumb && <img src={thumb} alt="" draggable={false} />}</span>
      <span className={s.stackName}>{fileStem(basename(path))}</span>
      <span className={s.stackFolder}>{unreadable ? "Could not be read" : where}</span>
    </button>
  );
}

/** A tile's pictures: four make a 2 × 2 mosaic; fewer, the first fills the tile, never a mosaic with an empty quarter. */
export const mosaicCount = (pictures: number) => (pictures >= 4 ? 4 : Math.min(pictures, 1));

/** The most characters of a folder's name a tile shows; a longer one loses its middle, at a word break, so tiles
    named alike ("Run results statistics 2", "… 3") keep the end that tells them apart. */
const CARD_NAME_CHARS = 30;

/** Up to four pictures of a folder's stacks (`mosaicCount`), each in its place as it is drawn; the folder's mark until
    then (breathing while the first is drawn), and when it holds no stack to picture. */
function Mosaic({ paths, waiting, results = false }: { paths: string[]; waiting: boolean; results?: boolean }) {
  const thumbs = useThumbs();
  const drawn = [...new Set(paths)].map((p) => thumbs[p]).filter((t): t is string => !!t);
  const pictures = drawn.slice(0, mosaicCount(drawn.length));
  if (pictures.length === 0)
    return (
      <span className={waiting ? s.markWaiting : s.mark} aria-hidden="true">
        {/* the folder's mark while its pictures are looked for too: a folder that never yields one (an edge case, a
            file no reader opens) is never an empty square (r13 aes N22) */}
        {results ? <ChartColumn {...ICON_XL} className={s.folderGlyph} /> : <Folder {...ICON_XL} className={s.folderGlyph} />}
      </span>
    );
  return (
    <span className={s.mosaic} data-count={Math.min(pictures.length, 3)}>
      {pictures.map((src, i) => (
        <img key={i} src={src} alt="" draggable={false} />
      ))}
    </span>
  );
}

/** Whether any of `paths` has its picture on the way. */
function useAnyPending(paths: readonly string[]): boolean {
  const thumbs = useThumbs();
  const first = paths.find((p) => !thumbs[p]) ?? "";
  return useThumbPending(first);
}

/** One folder: its pictures, its name and what it holds. Opens its last stack, or the library there.
    Without `peek` (a place the desktop app has not been given yet) nothing in it is read. */
function FolderCard({ card, onBrowse, peek = true, location = false }: { card: RecentCard; onBrowse: (path: string) => void; peek?: boolean; location?: boolean }) {
  const openStack = useApp((st) => st.openStack);
  const thumbs = useThumbs();
  const { data, isError: gone } = useFiles(peek ? card.path : null);
  const own = data ? folderStacks(data.entries) : [];
  // a dataset holds condition folders, not stacks: its pictures come from its first condition, and a
  // folder of datasets (analyses side by side, each with its conditions) from the first one's first condition
  const firstFolder = (entries: Entry[] | undefined) => entries?.find((e) => e.kind === "folder")?.path ?? null;
  // a location shows the folder's own mark: a stack picked from deep inside it would pass for a dataset of its own
  const sub = !location && data && !own.length ? firstFolder(data.entries) : null;
  const inSub = useFiles(sub).data;
  const subStacks = inSub ? folderStacks(inSub.entries) : [];
  const deeper = inSub && !subStacks.length ? firstFolder(inSub.entries) : null;
  const inDeeper = useFiles(deeper).data;
  const deeperStacks = inDeeper ? folderStacks(inDeeper.entries) : [];
  // a place that groups its datasets (by dye, by format) holds its first stacks one folder further down
  const deepest = inDeeper && !deeperStacks.length ? firstFolder(inDeeper.entries) : null;
  const inDeepest = useFiles(deepest).data;
  const found = own.length ? own : subStacks.length ? subStacks : deeperStacks.length ? deeperStacks : inDeepest ? folderStacks(inDeepest.entries) : [];
  const stacks = own.length ? own : found.filter((e) => !looksLikeBlank(e.path));
  // a dataset folder holds condition folders: its pictures are those of any stack inside it
  const inside = location ? [] : Object.keys(thumbs).filter((p) => p.startsWith(`${card.path}/`));
  const first = location ? [] : stacks.slice(0, 4).map((e) => e.path);
  useThumbsOf(first);
  // a folder since moved has no pictures to ask for: never a request for a stack that is gone (r14 walk-3 L-q)
  const shown = gone || location ? [] : [...card.opened, ...first, ...inside];
  // breathing until the folders it looks into are read and its first pictures drawn, never a blank tile
  const pending = useAnyPending(shown);
  const waiting = !location && (pending || (peek && !data && !gone) || (!!sub && !inSub) || (!!deeper && !inDeeper) || (!!deepest && !inDeepest));
  const opened = card.opened.length ? `, ${card.opened.length} opened before` : "";
  const open = () => {
    const last = card.opened[0];
    if (!last) return onBrowse(card.path);
    focusStageNext();
    openStack(last);
  };
  return (
    <li>
      <button type="button" className={s.card} title={elidedPath(card.path, true)} onClick={open}>
        <Mosaic paths={shown} waiting={waiting} results={!!data && isResultsFolder(data.entries)} />
        <span className={s.cardText}>
          <span className={s.cardName}>{middleTruncate(card.name, CARD_NAME_CHARS)}</span>
          {/* a folder that moved says so on its tile, before it is clicked (r13 walk-3 R13-11) */}
          <span className={s.cardDetail}>{[card.context, gone ? "Missing: moved or renamed" : data ? `${contentsText(data.entries)}${opened}` : null].filter(Boolean).join(" · ") || " "}</span>
        </span>
      </button>
    </li>
  );
}

/** Every folder FluoroStats may read, always listed, as Finder lists its locations: each with what
    it holds (the desktop app reads none before it is opened: a home folder may hold network
    volumes); a click browses it. One already a Recent card (`shown`) is not shown twice under another name. */
function RootCards({ onBrowse, shown }: { onBrowse: (path: string) => void; shown: readonly string[] }) {
  const { data } = useRoots();
  const roots = (data?.roots ?? []).filter((r) => !shown.includes(r));
  if (roots.length === 0) return null;
  return (
    <>
      <h2 className={s.subtitle}>Locations</h2>
      <ul className={s.cards} aria-label={READABLE_FOLDERS}>
        {roots.map((path) => (
          <FolderCard key={path} card={{ path, name: basename(path) || path, context: null, opened: [] }} onBrowse={onBrowse} peek={!host.desktop} location />
        ))}
      </ul>
    </>
  );
}

/** The dataset of each card's folder, by the engine's rule (`GET /api/dataset`, of its last stack opened, or of a file
    in a folder a run read: a one-condition run read its condition's folder, whose dataset is the folder above), as far
    as it has answered. */
function useDatasetsOf(cards: readonly RecentCard[]): ReadonlyMap<string, string> {
  const asked = cards.map((c) => c.opened[0] ?? `${c.path}/_`);
  const answers = useQueries({ queries: asked.map((p) => ({ queryKey: keys.dataset(p), queryFn: () => api.dataset(p), staleTime: Infinity, retry: false })) });
  return new Map(cards.flatMap((c, i) => (answers[i]?.data ? [[c.path, answers[i]!.data!.path] as const] : [])));
}

/** Explore with nothing open:the datasets and stacks worked on last, newest first, and a way to open another. */
export function RecentScreen({ onBrowse }: { onBrowse: (path: string | null) => void }) {
  const [recent] = useState(() => readRecent(safeLocalStorage()));
  const { data: jobs } = useJobs();
  const listed = recentCards(recent, jobs ?? []);
  const cards = byDataset(listed, useDatasetsOf(listed));
  const thumbs = useThumbs();
  const openStack = useApp((st) => st.openStack);
  const stacks = recent.slice(0, STACKS_SHOWN);
  useThumbsOf(stacks);
  return (
    // tabIndex -1: Firefox makes a scrolling box a tab stop of its own; its links and buttons are the stops (a11y A12)
    <div className={s.screen} tabIndex={-1}>
      {/* one name for the start screen, whatever it lists: the datasets to open; the way in on the same line
          (the top bar's mark already names the app: no second logo) */}
      <div className={s.head}>
        <h1 className={s.title}>Datasets</h1>
        <Tooltip content={SHORTCUTS.openFolder.label} shortcut="openFolder" className={s.openTip}>
          <Button icon={<FolderOpen {...ICON_LG} aria-hidden="true" />} onClick={() => onBrowse(null)}>
            Open a folder…
          </Button>
        </Tooltip>
      </div>
      {/* the first launch: what FluoroStats does with a folder, in the order the workspaces go */}
      {recent.length === 0 && cards.length === 0 && <p className={s.firstRun}>{`Open the folder that holds your stacks: ${DATASET_LAYOUT}.`}</p>}
      {host.desktop && <p className={s.dropHint}>Or drop a dataset folder or a stack anywhere on this window.</p>}
      {cards.length > 0 && (
        <>
          <h2 className={s.subtitle}>Recent</h2>
          <ul className={s.cards} aria-label="Recent">
            {cards.map((c) => (
              <FolderCard key={c.path} card={c} onBrowse={onBrowse} />
            ))}
          </ul>
        </>
      )}
      <RootCards onBrowse={onBrowse} shown={cards.map((c) => c.path)} />
      <RecentRuns jobs={jobs ?? []} />
      {stacks.length > 0 && (
        <>
          <h2 className={s.subtitle}>Stacks</h2>
          <ul className={s.stacks} aria-label="Stacks opened recently">
            {stacks.map((p) => (
              <li key={p}>
                <RecentStack path={p} thumb={thumbs[p]} onOpen={() => openStack(p)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
