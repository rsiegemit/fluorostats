import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, ImageOff, X } from "lucide-react";
import { api } from "@/api/client";
import { host } from "@/lib/host";
import { SaveLink } from "@/lib/host/SaveLink";
import { SAVE_VERB } from "@/lib/download";
import type { RunFile } from "@/api/types";
import { EmptyState, IconButton } from "@/components";
import { groupFigures, neighbour, sheetCaption, type Figure } from "./figures";
import s from "./FiguresTab.module.css";

/** The run's figures, grouped (QC overlays, 3D renders, summary figures), with a lightbox. */
export function FiguresTab({ files, names }: { files: RunFile[]; names?: ReadonlyMap<string, string> }) {
  const groups = groupFigures(files, names);
  const viewable = groups.flatMap((g) => g.figures.filter((f) => f.image));
  const [open, setOpen] = useState<number | null>(null);

  if (groups.length === 0) {
    return (
      <EmptyState title="No figures">
        This run wrote no images. Some analyses only draw figures when “Figures” is switched on in their settings.
      </EmptyState>
    );
  }
  return (
    <div className={s.page}>
      {groups.map((g) => (
        <section key={g.id} className={s.group} aria-labelledby={`fig-${g.id}`}>
          <div className={s.groupHead}>
            <h2 id={`fig-${g.id}`} className={s.h2}>
              {g.title}
              <span className={s.count}>{g.figures.length}</span>
            </h2>
            {g.description && <p className={s.lede}>{g.description}</p>}
          </div>
          <ul className={s.grid}>
            {g.figures.map((f) => (
              <FigureCard key={f.stem} figure={f} guess={g.id === "qc" ? 4 : 4 / 3} onOpen={() => setOpen(viewable.indexOf(f))} />
            ))}
          </ul>
        </section>
      ))}
      {open !== null && viewable[open] && (
        <Lightbox
          figures={viewable}
          index={open}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/** One figure, its tile shaped like the image (read from the PNG once it loads). */
function FigureCard({ figure, guess, onOpen }: { figure: Figure; guess: number; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  const [aspect, setAspect] = useState(figure.image ? guess : 4 / 3);
  const shape = broken ? 4 / 3 : aspect;
  return (
    <li className={s.card}>
      {figure.image ? (
        <button
          type="button"
          className={s.thumb}
          style={{ aspectRatio: String(shape) }}
          onClick={onOpen}
          title={figure.title}
          aria-label={`Enlarge ${figure.title}`}
        >
          {broken ? (
            <span className={s.broken}>
              <ImageOff size={20} strokeWidth={1.5} aria-hidden="true" />
              Could not load
            </span>
          ) : (
            <img
              src={api.rawUrl(figure.image.path)}
              alt=""
              loading="lazy"
              decoding="async"
              onLoad={(e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                if (w > 0 && h > 0) setAspect(w / h);
              }}
              onError={() => setBroken(true)}
            />
          )}
        </button>
      ) : (
        <a className={s.thumb} style={{ aspectRatio: String(shape) }} href={api.rawUrl(figure.pdf!.path)} aria-label={`Open ${figure.title} (PDF)`} onClick={openPdf(figure.pdf!.path)}>
          <span className={s.broken}>
            <FileText size={22} strokeWidth={1.5} aria-hidden="true" />
            PDF only
          </span>
        </a>
      )}
      <div className={s.meta}>
        <span className={s.title} title={figure.stem}>
          {sheetCaption(figure.title)}
        </span>
        <span className={s.links}>
          {figure.image && <DownloadLink file={figure.image} label="PNG" />}
          {figure.pdf && <DownloadLink file={figure.pdf} label="PDF" />}
        </span>
      </div>
    </li>
  );
}

/** Open a figure's PDF in its own app (the desktop app) or a new tab (a browser). */
const openPdf = (path: string) => (e: MouseEvent) => {
  e.preventDefault();
  void host.openFile(path, api.rawUrl(path));
};

function DownloadLink({ file, label }: { file: RunFile; label: string }) {
  return (
    <SaveLink className={s.dl} href={api.rawUrl(file.path, true)} filename={file.name.split("/").pop() ?? file.name} title={`${SAVE_VERB} ${file.name}`}>
      <Download size={12} strokeWidth={1.75} aria-hidden="true" />
      {label}
    </SaveLink>
  );
}

/** A full-size figure in a modal dialog: ← / → step through, Esc closes. */
function Lightbox({ figures, index, onIndex, onClose }: { figures: Figure[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const figure = figures[index]!;

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const go = (delta: 1 | -1) => onIndex(neighbour(figures.length, index, delta));

  return (
    <dialog
      ref={dialog}
      className={s.lightbox}
      aria-label={figure.title}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(1);
        else if (e.key === "ArrowLeft") go(-1);
      }}
      onMouseDown={(e) => {
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className={s.lbBar}>
        <span className={s.lbTitle}>{figure.title}</span>
        <span className={s.lbCount}>
          {index + 1} of {figures.length}
        </span>
        <span className={s.lbActions}>
          {figure.image && <DownloadLink file={figure.image} label="PNG" />}
          {figure.pdf && <DownloadLink file={figure.pdf} label="PDF" />}
          <IconButton autoFocus label="Close (Esc)" icon={<X size={16} strokeWidth={1.75} />} onClick={() => dialog.current?.close()} />
        </span>
      </div>
      <div className={s.lbStage}>
        {figures.length > 1 && (
          <IconButton className={s.prev} label="Previous figure (←)" icon={<ChevronLeft size={20} strokeWidth={1.75} />} onClick={() => go(-1)} />
        )}
        {figure.image && <img key={figure.image.path} src={api.rawUrl(figure.image.path)} alt={figure.title} className={s.lbImage} />}
        {figures.length > 1 && (
          <IconButton className={s.next} label="Next figure (→)" icon={<ChevronRight size={20} strokeWidth={1.75} />} onClick={() => go(1)} />
        )}
      </div>
    </dialog>
  );
}
