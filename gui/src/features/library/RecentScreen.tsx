import { useState } from "react";
import { Folder, FolderOpen } from "lucide-react";
import { useFiles, useRoots } from "@/api/hooks";
import { Button, Keys, Tooltip } from "@/components";
import { useApp } from "@/app/store";
import { readRecent } from "@/features/jobs/paletteModel";
import { basename, dirname, fileStem } from "@/lib/format";
import { SHORTCUTS } from "@/lib/shortcuts";
import { safeLocalStorage } from "@/lib/storage";
import { useThumbs } from "@/lib/thumbs";
import { contentsText, folderStacks, recentFolders } from "./stackModel";
import s from "./RecentScreen.module.css";

const FOLDERS_SHOWN = 6;
const STACKS_SHOWN = 6;

interface Card {
  path: string;
  name: string;
  /** Stacks opened from it before, newest first. */
  opened: string[];
}

/** Four pictures of a folder's stacks, one, or a folder mark when none was opened here yet. */
function Mosaic({ paths }: { paths: string[] }) {
  const thumbs = useThumbs();
  const pictures = [...new Set(paths)].map((p) => thumbs[p]).filter((t): t is string => !!t).slice(0, 4);
  if (!pictures.length)
    return (
      <span className={s.mark}>
        <Folder size={28} strokeWidth={1.25} aria-hidden="true" />
      </span>
    );
  // four make a mosaic; fewer, the newest alone
  if (pictures.length < 4) return <img className={s.mark} src={pictures[0]} alt="" draggable={false} />;
  return (
    <span className={s.mosaic}>
      {[0, 1, 2, 3].map((i) => (pictures[i] ? <img key={i} src={pictures[i]} alt="" draggable={false} /> : <span key={i} />))}
    </span>
  );
}

/** One folder: its pictures, its name and what it holds. Opens its last stack, or the library there. */
function FolderCard({ card, onBrowse }: { card: Card; onBrowse: (path: string) => void }) {
  const openStack = useApp((st) => st.openStack);
  const { data } = useFiles(card.path);
  const stacks = data ? folderStacks(data.entries) : [];
  const opened = card.opened.length ? `, ${card.opened.length} opened before` : "";
  return (
    <li>
      <button type="button" className={s.card} title={card.path} onClick={() => (card.opened[0] ? openStack(card.opened[0]) : onBrowse(card.path))}>
        <Mosaic paths={[...card.opened, ...stacks.map((e) => e.path)]} />
        <span className={s.cardText}>
          <span className={s.cardName}>{card.name}</span>
          <span className={s.cardDetail}>{data ? `${contentsText(data.entries)}${opened}.` : " "}</span>
        </span>
      </button>
    </li>
  );
}

/** The folders to show: those of the stacks opened before, else (a first launch) the allowed folder's own. */
function useCards(recent: string[]): { title: string; cards: Card[] } {
  const roots = useRoots();
  const root = roots.data?.roots[0] ?? null;
  const fromHistory = recentFolders(recent).slice(0, FOLDERS_SHOWN);
  const listing = useFiles(fromHistory.length ? null : root);
  if (fromHistory.length) return { title: "Recent", cards: fromHistory.map((f) => ({ path: f.path, name: f.name, opened: f.stacks })) };
  // the folders changed last first: the work in hand, not the alphabet's first
  const folders = (listing.data?.entries ?? [])
    .filter((e) => e.kind === "folder")
    .sort((a, b) => b.modified - a.modified)
    .slice(0, FOLDERS_SHOWN);
  return { title: root ? basename(root) : "Recent", cards: folders.map((f) => ({ path: f.path, name: f.name, opened: [] })) };
}

/** Explore with nothing open: the folders and stacks opened before, and a way to open another. */
export function RecentScreen({ onBrowse }: { onBrowse: (path: string | null) => void }) {
  const [recent] = useState(() => readRecent(safeLocalStorage()));
  const { title, cards } = useCards(recent);
  const thumbs = useThumbs();
  const openStack = useApp((st) => st.openStack);
  const stacks = recent.slice(0, STACKS_SHOWN);
  return (
    <div className={s.screen}>
      <div className={s.main}>
        <h1 className={s.title}>{title}</h1>
        <ul className={s.cards} aria-label="Folders">
          {cards.map((c) => (
            <FolderCard key={c.path} card={c} onBrowse={onBrowse} />
          ))}
        </ul>
        {stacks.length > 0 && (
          <>
            <h2 className={s.subtitle}>Stacks opened recently</h2>
            <ul className={s.stacks} aria-label="Stacks opened recently">
              {stacks.map((p) => (
                <li key={p}>
                  <button type="button" className={s.stack} title={p} onClick={() => openStack(p)}>
                    <span className={s.stackThumb}>{thumbs[p] && <img src={thumbs[p]} alt="" draggable={false} />}</span>
                    <span className={s.stackName}>{fileStem(basename(p))}</span>
                    <span className={s.stackFolder}>{basename(dirname(p))}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className={s.side}>
        <Tooltip content={SHORTCUTS.openFolder.label} shortcut="openFolder" className={s.openTip}>
          <Button variant="primary" className={s.open} icon={<FolderOpen size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => onBrowse(null)}>
            Open a folder…
          </Button>
        </Tooltip>
        <p className={s.hint}>
          Or find any stack by name with <Keys keys={SHORTCUTS.palette.keys} />
        </p>
      </div>
    </div>
  );
}
