import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import {
  ArrowDown,
  ArrowUp,
  CornerDownLeft,
  FileStack,
  FlaskConical,
  FolderOpen,
  LayoutGrid,
  Microscope,
  Play,
  Search,
  Table2,
} from "lucide-react";
import { useJobs } from "@/api/hooks";
import { useApp } from "@/app/store";
import { Badge, Kbd } from "@/components";
import { basename, dirname } from "@/lib/format";
import { fmtWhen, resultsHref, sortJobs, statusLabel, statusTone } from "./jobModel";
import { useKindLabel } from "./useKindLabel";
import {
  groupRanked,
  highlight,
  rank,
  readRecent,
  safeLocalStorage,
  step,
  withRecent,
  writeRecent,
  type PaletteItem,
} from "./paletteModel";
import s from "./CommandPalette.module.css";

const OPEN_EVENT = "fluorostats:command-palette";

/** Open the command palette from anywhere (the top bar's search button). */
export function openCommandPalette() {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

interface Command extends PaletteItem {
  icon: ReactNode;
  run: () => void;
  keys?: string[];
  badge?: ReactNode;
}

const ICON = { size: 15, strokeWidth: 1.75, "aria-hidden": true } as const;

/** Workspace shortcuts: press G, then the letter (when not typing in a field). */
const GO = [
  { key: "e", to: "/", title: "Go to Explore", icon: <Microscope {...ICON} />, keywords: "viewer stack library home" },
  { key: "x", to: "/experiment", title: "Go to Experiment", icon: <LayoutGrid {...ICON} />, keywords: "conditions batch groups" },
  { key: "r", to: "/results", title: "Go to Results", icon: <Table2 {...ICON} />, keywords: "runs tables figures outputs" },
];

const typing = (el: Element | null) =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);

/** ⌘K / Ctrl+K: jump anywhere, open recent stacks and results, start a run. */
export function CommandPalette() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const listId = useId();
  const recent = useRecentStacks();
  const openStack = useApp((st) => st.openStack);
  const { data: jobs } = useJobs();
  const kindLabel = useKindLabel();

  const show = useCallback(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    setQuery("");
    setActive(0);
    d.showModal();
    setOpen(true);
  }, []);
  const close = useCallback(() => dialog.current?.close(), []);

  // Global keys: ⌘K / Ctrl+K toggles; "g" then e / x / r jumps between workspaces.
  useEffect(() => {
    let goPending = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) close();
        else show();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || dialog.current?.open || typing(document.activeElement)) return;
      const key = e.key.toLowerCase();
      if (goPending && Date.now() - goPending < 1200) {
        const target = GO.find((g) => g.key === key);
        goPending = 0;
        if (target) {
          e.preventDefault();
          navigate(target.to);
        }
        return;
      }
      if (key === "g") goPending = Date.now();
    };
    const onOpen = () => show();
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [show, close, navigate]);

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => navigate(to);
    const list: Command[] = [
      {
        id: "run",
        group: "Actions",
        title: "Run an experiment",
        detail: "Group stacks by condition, add blanks, run",
        keywords: "batch analysis start new",
        icon: <Play {...ICON} />,
        run: go("/experiment"),
      },
      {
        id: "open-folder",
        group: "Actions",
        title: "Open a results folder…",
        detail: "Read the tables, figures and record of any earlier run",
        keywords: "results output browse run_config",
        icon: <FolderOpen {...ICON} />,
        run: go("/results?browse=1"),
      },
      ...GO.map((g) => ({
        id: `go-${g.key}`,
        group: "Go to",
        title: g.title,
        keywords: g.keywords,
        icon: g.icon,
        keys: ["G", g.key.toUpperCase()],
        run: go(g.to),
      })),
      ...recent.map((path) => ({
        id: `stack:${path}`,
        group: "Recent stacks",
        title: basename(path),
        detail: dirname(path),
        icon: <FileStack {...ICON} />,
        run: () => {
          openStack(path);
          navigate("/");
        },
      })),
      ...sortJobs(jobs ?? []).slice(0, 12).map((job) => ({
        id: `job:${job.id}`,
        group: "Recent runs",
        title: job.label || kindLabel(job.kind),
        detail: `${kindLabel(job.kind)}, ${fmtWhen(job.created)}`,
        keywords: `${statusLabel(job.status)} ${job.kind}`,
        icon: <FlaskConical {...ICON} />,
        badge: job.status === "succeeded" ? null : <Badge tone={statusTone(job.status)}>{statusLabel(job.status)}</Badge>,
        run: go(resultsHref(job.id)),
      })),
    ];
    return list;
  }, [recent, jobs, navigate, openStack, kindLabel]);

  const groups = useMemo(() => groupRanked(rank(commands, query), query, 5), [commands, query]);
  const flat = useMemo(() => groups.flatMap((g) => g.entries), [groups]);
  const activeIndex = Math.min(active, flat.length - 1);
  const current = flat[activeIndex];

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    if (!open || !current) return;
    document.getElementById(optionId(listId, activeIndex))?.scrollIntoView?.({ block: "nearest" });
  }, [open, current, activeIndex, listId]);

  const choose = (cmd: Command) => {
    close();
    cmd.run();
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => step(i, e.key === "ArrowDown" ? 1 : -1, flat.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (current) choose(current.item);
    }
  };

  let index = -1;
  return (
    <dialog
      ref={dialog}
      className={s.dialog}
      aria-label="Command palette"
      // The close event is queued: ignore one that arrives after the palette reopened.
      onClose={() => {
        if (!dialog.current?.open) setOpen(false);
      }}
      onMouseDown={(e) => {
        if (e.target === dialog.current) close(); // a click on the backdrop
      }}
    >
      {open && (
        <div className={s.panel} onKeyDown={onKeyDown}>
          <div className={s.searchRow}>
            <Search size={16} strokeWidth={1.75} className={s.searchIcon} aria-hidden="true" />
            <input
              className={s.input}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search actions, stacks and runs"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={current ? optionId(listId, activeIndex) : undefined}
              spellCheck={false}
            />
            <Kbd>esc</Kbd>
          </div>
          <div className={s.list} id={listId} role="listbox" aria-label="Commands">
            {flat.length === 0 ? (
              <p className={s.none}>
                Nothing matches “{query}”. Try the name of a stack, a run, or a workspace such as Results.
              </p>
            ) : (
              groups.map((g, gi) => (
                <div key={g.name} role="group" aria-labelledby={`${listId}-g${gi}`} className={s.group}>
                  <div className={s.groupName} id={`${listId}-g${gi}`}>
                    {g.name}
                  </div>
                  {g.entries.map(({ item, match }) => {
                    index += 1;
                    const i = index;
                    const on = i === activeIndex;
                    return (
                      <div
                        key={item.id}
                        id={optionId(listId, i)}
                        role="option"
                        aria-selected={on}
                        className={clsx(s.option, on && s.optionOn)}
                        onMouseMove={() => !on && setActive(i)}
                        onClick={() => choose(item)}
                      >
                        <span className={s.icon}>{item.icon}</span>
                        <span className={s.text}>
                          <span className={s.title}>
                            {highlight(item.title, match.indices).map((r, k) =>
                              r.hit ? (
                                <mark key={k} className={s.hit}>
                                  {r.text}
                                </mark>
                              ) : (
                                <span key={k}>{r.text}</span>
                              ),
                            )}
                          </span>
                          {item.detail && <span className={s.detail}>{item.detail}</span>}
                        </span>
                        {item.badge}
                        {item.keys && (
                          <span className={s.keys} aria-label={`Shortcut ${item.keys.join(" then ")}`}>
                            {item.keys.map((k) => (
                              <Kbd key={k}>{k}</Kbd>
                            ))}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
          <div className={s.foot} aria-hidden="true">
            <span>
              <Kbd>
                <ArrowUp size={11} strokeWidth={2} />
              </Kbd>
              <Kbd>
                <ArrowDown size={11} strokeWidth={2} />
              </Kbd>
              to move
            </span>
            <span>
              <Kbd>
                <CornerDownLeft size={11} strokeWidth={2} />
              </Kbd>
              to open
            </span>
            <span>
              <Kbd>esc</Kbd>
              to close
            </span>
          </div>
        </div>
      )}
    </dialog>
  );
}

const optionId = (listId: string, index: number) => `${listId}-opt-${index}`;

/** Recent stacks, kept in localStorage and updated whenever a stack is opened. */
function useRecentStacks(): string[] {
  const stackPath = useApp((st) => st.stackPath);
  const [recent, setRecent] = useState<string[]>(() => readRecent(safeLocalStorage()));
  useEffect(() => {
    if (!stackPath) return;
    setRecent((list) => {
      const next = withRecent(list, stackPath);
      writeRecent(safeLocalStorage(), next);
      return next;
    });
  }, [stackPath]);
  return recent;
}
