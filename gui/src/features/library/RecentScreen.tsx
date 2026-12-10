import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { api } from "@/api/client";
import { useFiles, useJobs, useRoots } from "@/api/hooks";
import { BrandLockup, Button, Tooltip } from "@/components";
import { useApp } from "@/app/store";
import { readRecent } from "@/features/jobs/paletteModel";
import { basename, dirname, fileStem } from "@/lib/format";
import { SHORTCUTS } from "@/lib/shortcuts";
import { safeLocalStorage } from "@/lib/storage";
import { THUMB_SIZE, requestThumb, useThumbFailed, useThumbs } from "@/lib/thumbs";
import { datasetName } from "@/lib/runName";
import { looksLikeBlank } from "./libraryModel";
import { contentsText, folderStacks } from "./stackModel";
import { recentCards, type RecentCard } from "./recentModel";
import { RecentRuns } from "@/features/results/RecentRuns";
import { host } from "@/lib/host";
import s from "./RecentScreen.module.css";

const STACKS_SHOWN = 6;

/** Ask for the pictures of `paths` not drawn yet (one stack read each, at most once). */
function useThumbsOf(paths: readonly string[]) {
  const wanted = paths.join("\n");
  useEffect(() => wanted.split("\n").filter(Boolean).forEach((p) => requestThumb(p, api.thumbUrl(p, 0, 2 * THUMB_SIZE))), [wanted]);
}

/** A stack opened recently: its picture, name and folder; one that could not be read says so. */
function RecentStack({ path, thumb, onOpen }: { path: string; thumb: string | undefined; onOpen: () => void }) {
  const unreadable = useThumbFailed(path);
  return (
    <button type="button" className={s.stack} title={path} onClick={onOpen}>
      <span className={s.stackThumb}>{thumb && <img src={thumb} alt="" draggable={false} />}</span>
      <span className={s.stackName}>{fileStem(basename(path))}</span>
      <span className={s.stackFolder}>{unreadable ? "Could not be read" : `${datasetName(dirname(dirname(path)))} › ${basename(dirname(path))}`}</span>
    </button>
  );
}

/** Four pictures of a folder's stacks, or the newest alone when fewer; a plain tile before any is drawn. */
function Mosaic({ paths }: { paths: string[] }) {
  const thumbs = useThumbs();
  const pictures = [...new Set(paths)].map((p) => thumbs[p]).filter((t): t is string => !!t).slice(0, 4);
  if (pictures.length < 4) return <span className={s.mark}>{pictures[0] && <img src={pictures[0]} alt="" draggable={false} />}</span>;
  return (
    <span className={s.mosaic}>
      {pictures.map((src, i) => (
        <img key={i} src={src} alt="" draggable={false} />
      ))}
    </span>
  );
}

/** One folder: its pictures, its name and what it holds. Opens its last stack, or the library there. */
function FolderCard({ card, onBrowse }: { card: RecentCard; onBrowse: (path: string) => void }) {
  const openStack = useApp((st) => st.openStack);
  const thumbs = useThumbs();
  const { data } = useFiles(card.path);
  const own = data ? folderStacks(data.entries) : [];
  // a dataset holds condition folders, not stacks: its pictures come from its first condition
  const sub = data && !own.length ? (data.entries.find((e) => e.kind === "folder")?.path ?? null) : null;
  const inSub = useFiles(sub).data;
  const stacks = own.length ? own : inSub ? folderStacks(inSub.entries).filter((e) => !looksLikeBlank(e.path)) : [];
  // a dataset folder holds condition folders: its pictures are those of any stack inside it
  const inside = Object.keys(thumbs).filter((p) => p.startsWith(`${card.path}/`));
  const first = stacks.slice(0, 4).map((e) => e.path);
  useThumbsOf(first);
  const opened = card.opened.length ? `, ${card.opened.length} opened before` : "";
  return (
    <li>
      <button type="button" className={s.card} title={card.path} onClick={() => (card.opened[0] ? openStack(card.opened[0]) : onBrowse(card.path))}>
        <Mosaic paths={[...card.opened, ...first, ...inside]} />
        <span className={s.cardText}>
          <span className={s.cardName}>{card.name}</span>
          <span className={s.cardDetail}>{[card.context, data ? `${contentsText(data.entries)}${opened}` : null].filter(Boolean).join(" · ") || " "}</span>
        </span>
      </button>
    </li>
  );
}

/** A first launch: the folders FluoroStats may read, each with what it holds; a click browses it. */
function RootCards({ onBrowse }: { onBrowse: (path: string) => void }) {
  const { data } = useRoots();
  const roots = data?.roots ?? [];
  if (roots.length === 0) return null;
  return (
    <ul className={s.cards} aria-label="Folders FluoroStats may read">
      {roots.map((path) => (
        <FolderCard key={path} card={{ path, name: basename(path) || path, context: null, opened: [] }} onBrowse={onBrowse} />
      ))}
    </ul>
  );
}

/** Explore with nothing open: the datasets and stacks worked on last, newest first, and a way to open another. */
export function RecentScreen({ onBrowse }: { onBrowse: (path: string | null) => void }) {
  const [recent] = useState(() => readRecent(safeLocalStorage()));
  const { data: jobs } = useJobs();
  const cards = recentCards(recent, jobs ?? []);
  const thumbs = useThumbs();
  const openStack = useApp((st) => st.openStack);
  const stacks = recent.slice(0, STACKS_SHOWN);
  useThumbsOf(stacks);
  return (
    <div className={s.screen}>
      <BrandLockup className={s.brand} />
      {/* one name for the start screen, whatever it lists: the datasets to open */}
      <h1 className={s.title}>Datasets</h1>
      {/* the first launch: what FluoroStats does with a folder, in the order the workspaces go */}
      {recent.length === 0 && cards.length === 0 && (
        <p className={s.firstRun}>
          Open the folder that holds your stacks, one sub-folder per condition. Tune an analysis on one stack in Explore, set up the conditions in Experiment and run them, then read the
          answers in Results.
        </p>
      )}
      <Tooltip content={SHORTCUTS.openFolder.label} shortcut="openFolder" className={s.openTip}>
        <Button icon={<FolderOpen {...ICON_LG} aria-hidden="true" />} onClick={() => onBrowse(null)}>
          Open a folder…
        </Button>
      </Tooltip>
      {host.desktop && <p className={s.dropHint}>Or drop a dataset folder or a stack anywhere on this window.</p>}
      {/* the desktop app reads no folder before one is chosen (a home folder may hold network volumes) */}
      {cards.length === 0 && stacks.length === 0 && !host.desktop && <RootCards onBrowse={onBrowse} />}
      {cards.length > 0 && (
        <ul className={s.cards} aria-label="Folders">
          {cards.map((c) => (
            <FolderCard key={c.path} card={c} onBrowse={onBrowse} />
          ))}
        </ul>
      )}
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
