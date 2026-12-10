import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, ImageOff, X } from "lucide-react";
import { ICON_LG, ICON_SM, ICON_XL } from "@/components/icon";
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
  const groupOf = new Map(groups.flatMap((g) => g.figures.map((f) => [f, g.title] as const)));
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
          <ul className={s.grid} data-shape={g.id === "qc" ? "strip" : "page"}>
            {g.figures.map((f) => (
              <FigureCard key={f.stem} figure={f} onOpen={() => setOpen(viewable.indexOf(f))} />
            ))}
          </ul>
        </section>
      ))}
      {open !== null && viewable[open] && (
        <Lightbox
          figures={viewable}
          groupOf={(f) => groupOf.get(f) ?? ""}
          index={open}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/**
 * One figure on the contact sheet: the print centred on a mat of one shape for its whole
 * group (so rows line up whatever the PNG's size), its name below in the app's type.
 */
function FigureCard({ figure, onOpen }: { figure: Figure; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <li className={s.card}>
      {figure.image ? (
        <button
          type="button"
          className={s.thumb}
          onClick={onOpen}
          title={figure.title}
          aria-label={`Enlarge ${figure.title}`}
        >
          {broken ? (
            <span className={s.broken}>
              <ImageOff {...ICON_XL} aria-hidden="true" />
              Could not load
            </span>
          ) : (
            <img
              src={api.rawUrl(figure.image.path)}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setBroken(true)}
            />
          )}
        </button>
      ) : (
        <a className={s.thumb} href={api.rawUrl(figure.pdf!.path)} aria-label={`Open ${figure.title} (PDF)`} onClick={openPdf(figure.pdf!.path)}>
          <span className={s.broken}>
            <FileText {...ICON_XL} aria-hidden="true" />
            PDF only
          </span>
        </a>
      )}
      <div className={s.meta}>
        <span className={s.title} title={figure.title}>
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
      <Download {...ICON_SM} aria-hidden="true" />
      {label}
    </SaveLink>
  );
}

/** The lightbox's live line: where a step landed (its name changes silently otherwise). */
const StepSaid = ({ said }: { said: string | false }) => (
  <p role="status" className="visually-hidden">
    {said || ""}
  </p>
);

/** Open `dialog` as a modal once, on its Close: showModal alone focuses its first control (PNG), and every sheet opens on Close. */
function useModalOnClose(dialog: RefObject<HTMLDialogElement>) {
  useEffect(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    d.showModal();
    d.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [dialog]);
}

/** A full-size figure in a modal dialog: ← / → step through (each step said aloud), Esc closes. */
function Lightbox({ figures, groupOf, index, onIndex, onClose }: { figures: Figure[]; groupOf: (f: Figure) => string; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const figure = figures[index]!;
  const [stepped, setStepped] = useState(false);

  useModalOnClose(dialog);

  const go = (delta: 1 | -1) => {
    setStepped(true);
    onIndex(neighbour(figures.length, index, delta));
  };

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
          <IconButton data-autofocus label="Close (Esc)" icon={<X {...ICON_LG} />} onClick={() => dialog.current?.close()} />
        </span>
      </div>
      <StepSaid said={stepped && `Figure ${index + 1} of ${figures.length}: ${figure.title}`} />
      <div className={s.lbStage}>
        {figures.length > 1 && (
          <IconButton className={s.prev} label="Previous figure (←)" icon={<ChevronLeft {...ICON_XL} />} onClick={() => go(-1)} />
        )}
        {figure.image && (
          <figure className={s.lbFigure}>
            <img key={figure.image.path} src={api.rawUrl(figure.image.path)} alt={figure.title} className={s.lbImage} />
            <figcaption className={s.lbCaption}>
              {sheetCaption(figure.title)}
              <span className={s.lbGroup}>{groupOf(figure)}</span>
            </figcaption>
          </figure>
        )}
        {figures.length > 1 && (
          <IconButton className={s.next} label="Next figure (→)" icon={<ChevronRight {...ICON_XL} />} onClick={() => go(1)} />
        )}
      </div>
    </dialog>
  );
}
