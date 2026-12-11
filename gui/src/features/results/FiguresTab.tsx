import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, ImageOff, Maximize2, X } from "lucide-react";
import { ICON_LG, ICON_SM, ICON_XL } from "@/components/icon";
import { api } from "@/api/client";
import { host } from "@/lib/host";
import { SaveLink } from "@/lib/host/SaveLink";
import { SAVE_VERB } from "@/lib/download";
import type { RunFile } from "@/api/types";
import { IconButton } from "@/components";
import { groupFigures, neighbour, sheetCaption, type Figure } from "./figures";
import s from "./FiguresTab.module.css";

/**
 * The run's figures as a viewer does them (Preview's sidebar, FlowJo's layout list): every
 * figure a row in a list on the left, grouped (QC overlays, 3D renders, summary figures),
 * the chosen one large on paper beside it, with its files; Enlarge opens the lightbox.
 * ↑ / ↓ step through the list.
 */
export function FiguresTab({ files, names }: { files: RunFile[]; names?: ReadonlyMap<string, string> }) {
  const groups = groupFigures(files, names);
  const all = groups.flatMap((g) => g.figures);
  const viewable = all.filter((f) => f.image);
  const groupOf = new Map(groups.flatMap((g) => g.figures.map((f) => [f, g] as const)));
  const [at, setAt] = useState(0);
  const [enlarged, setEnlarged] = useState(false);
  const list = useRef<HTMLElement>(null);
  const browser = useFitsWindow();

  // nothing to show: one line at the top left, never a centred hero
  if (all.length === 0) return <p className={s.none}>This run wrote no images. Some analyses draw figures only when “Figures” is on in their settings.</p>;
  const current = all[Math.min(at, all.length - 1)]!;
  const step = (to: number) => {
    const next = Math.max(0, Math.min(all.length - 1, to));
    setAt(next);
    list.current?.querySelectorAll<HTMLElement>("[data-figure]")[next]?.focus();
  };
  return (
    <div ref={browser} className={s.browser}>
      <nav
        ref={list}
        className={s.list}
        aria-label="Figures"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            step(all.indexOf(current) + (e.key === "ArrowDown" ? 1 : -1));
          }
        }}
      >
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`fig-${g.id}`}>
            <h2 id={`fig-${g.id}`} className={s.listHead}>
              {g.title}
              <span className={s.count}>{g.figures.length}</span>
            </h2>
            <ul className={s.rows}>
              {g.figures.map((f) => (
                <li key={f.stem}>
                  <FigureRow figure={f} current={f === current} onPick={() => setAt(all.indexOf(f))} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <FigureView figure={current} group={groupOf.get(current)} onEnlarge={current.image ? () => setEnlarged(true) : undefined} />
      {enlarged && current.image && (
        <Lightbox
          figures={viewable}
          groupOf={(f) => groupOf.get(f)?.title ?? ""}
          index={viewable.indexOf(current)}
          onIndex={(i) => setAt(all.indexOf(viewable[i]!))}
          onClose={() => setEnlarged(false)}
        />
      )}
    </div>
  );
}

/** A figure's row in the list: a small print and its name; the chosen one marked, as a source list marks it. */
function FigureRow({ figure, current, onPick }: { figure: Figure; current: boolean; onPick: () => void }) {
  return (
    <button type="button" data-figure className={s.row} aria-current={current || undefined} tabIndex={current ? 0 : -1} title={figure.title} onClick={onPick}>
      <span className={s.rowThumb} aria-hidden="true">
        {figure.image ? <img src={api.rawUrl(figure.image.path)} alt="" loading="lazy" decoding="async" /> : <FileText {...ICON_LG} />}
      </span>
      <span className={s.rowName}>{sheetCaption(figure.title)}</span>
    </button>
  );
}

/** The chosen figure large on paper, its name, group and files above it. */
function FigureView({ figure, group, onEnlarge }: { figure: Figure; group: { title: string; description?: string } | undefined; onEnlarge?: () => void }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <section className={s.viewer} aria-label={figure.title}>
      <div className={s.viewerBar}>
        <h2 className={s.viewerTitle} title={figure.title}>
          {sheetCaption(figure.title)}
        </h2>
        <span className={s.links}>
          {figure.image && <DownloadLink file={figure.image} label="PNG" />}
          {figure.pdf && <DownloadLink file={figure.pdf} label="PDF" />}
          {onEnlarge && <IconButton size="sm" label={`Enlarge ${figure.title}`} icon={<Maximize2 {...ICON_LG} />} onClick={onEnlarge} />}
        </span>
      </div>
      {group?.description && <p className={s.lede}>{group.description}</p>}
      <div className={s.stage}>
        {figure.image ? (
          broken === figure.image.path ? (
            <span className={s.broken}>
              <ImageOff {...ICON_XL} aria-hidden="true" />
              This figure could not be loaded. Its file may have moved; save it with PNG to check.
            </span>
          ) : (
            <img key={figure.image.path} className={s.print} src={api.rawUrl(figure.image.path)} alt={figure.title} onDoubleClick={onEnlarge} onError={() => setBroken(figure.image!.path)} />
          )
        ) : (
          <a className={s.broken} href={api.rawUrl(figure.pdf!.path)} onClick={openPdf(figure.pdf!.path)}>
            <FileText {...ICON_XL} aria-hidden="true" />
            This figure was saved as a PDF only. Open it
          </a>
        )}
      </div>
    </section>
  );
}

/**
 * The viewer's height: from its top to the window's bottom, whatever sits above it (a run's notices, the tab
 * strip), so the print is fitted whole in the window and never runs off its bottom edge.
 */
function useFitsWindow() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => el.style.setProperty("height", `${Math.max(240, window.innerHeight - el.getBoundingClientRect().top - window.scrollY)}px`);
    fit();
    window.addEventListener("resize", fit);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    if (el.parentElement) observer?.observe(el.parentElement);
    return () => {
      window.removeEventListener("resize", fit);
      observer?.disconnect();
    };
  });
  return ref;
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
