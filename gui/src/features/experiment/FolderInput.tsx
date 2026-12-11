import { useEffect, useState } from "react";
import { FolderSearch } from "lucide-react";
import { ICON } from "@/components/icon";
import type { Entry, Param } from "@/api/types";
import { useQuery } from "@tanstack/react-query";
import { keys, useFiles } from "@/api/hooks";
import { Button, EmptyState, Field, Notice, NoticeActions, Select, Skeleton } from "@/components";
import { basename, dirname, listed } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import { KindIcon } from "@/features/library/FileList";
import { FOLDER_UNLISTED, naturalCompare } from "@/features/library/libraryModel";
import { conditionSeries, seriesVar } from "@/lib/color";
import { NEST_SEPARATOR } from "./fill";
import { listTree } from "./fillFromFolder";
import { useFolderLeaveOut, useFolderLeftOut } from "./folderLeaveOut";
import { useUnreadable } from "./thumbs";
import { useModKey } from "@/lib/useModKey";
import { useApp } from "@/app/store";
import { useDatasetOf } from "@/features/jobs/useTreeStacks";
import { folderConditions, mixedConditions } from "./folderReads";
import s from "./FolderInput.module.css";

/** The files a folder analysis can read: 3D network only z-stacks, 2D coverage images too; never a preview beside a raw stack. */
const readable = (analysis: string | undefined) => (e: Entry) => !e.derived && (e.kind === "volume" || (analysis !== "quant3d" && e.kind === "image"));

/**
 * What a folder analysis reads, as its command finds it by default (`cli.quant_inputs`): the readable files
 * but a label image or mask beside the image it labels (`--label-images beside`).
 */
export const readsEntry = (analysis: string | undefined) => (e: Entry) => readable(analysis)(e) && !e.label_of;

/** The readable files named like a label image or mask: Run asks whether to leave them out. */
export const labelEntry = (analysis: string | undefined) => (e: Entry) => readable(analysis)(e) && !!e.labels;

interface FolderInputProps {
  /** The folder analysis (quant3d or quant2d): what it reads. */
  analysis: string;
  folder: string | null;
  onFolder: (path: string) => void;
  /** The analysis's "condition comes from" setting, shown beside the folder it reads. */
  conditionParam: Param | undefined;
  conditionFrom: string;
  onConditionFrom: (v: string) => void;
}

/** The input of a folder analysis: the folder, its condition sub-folders (read-only)
    and how samples are grouped into conditions. */
export function FolderInput({ analysis, folder, onFolder, conditionParam, conditionFrom, onConditionFrom }: FolderInputProps) {
  // the picker opens only when asked: opened on mount it popped up unasked (a native sheet in the app), and a
  // choice made in it was lost when the analysis resolved and this input was replaced
  const [picking, setPicking] = useState(false);
  const inputs = useFolderInputs(folder, analysis, conditionFrom);
  // with no folder yet, the picker opens on the open stack's dataset (the folder of condition folders), never inside one condition
  const dataset = useDatasetOf(useApp((st) => st.stackPath));

  return (
    <div className={s.wrap}>
      <div className={s.folderRow}>
        <div className={s.folderText}>
          <span className={s.caption}>Input folder</span>
          <strong className={s.folder} title={folder ?? undefined}>
            {folder ? basename(folder) : "None chosen"}
          </strong>
        </div>
        <Button size="sm" icon={<FolderSearch {...ICON} />} onClick={() => setPicking(!picking)} aria-expanded={picking}>
          {folder ? "Change" : "Choose folder"}
        </Button>
      </div>
      {picking && (
        <FolderPicker
          title="Folder to analyse"
          start={folder ?? dataset}
          tall
          mode={{
            kind: "folder",
            action: "Analyse",
            onPick: (p) => {
              onFolder(p);
              setPicking(false);
            },
          }}
          onCancel={() => setPicking(false)}
        />
      )}

      {conditionParam && <ConditionFromField param={conditionParam} value={conditionFrom} onChange={onConditionFrom} />}
      {conditionFrom === "filename" && (
        <Notice tone="warn" title="Every file becomes its own condition">
          Grouped by file name, each condition has one sample, so no two conditions can be tested against each other. To group files, put each condition&apos;s files in a folder of its own and group by the folder they are in.
        </Notice>
      )}

      {conditionFrom === "parent" && <MixedNotice mixed={inputs.mixed} onGroupAbove={() => onConditionFrom("grandparent")} />}
      {inputs.labelFiles.length > 0 && <LabelFilesNotice files={inputs.labelFiles} />}
      {folder && <LeftOutNotice folder={folder} leftOut={inputs.leftOut} />}
      {folder && <FolderTree folder={folder} conditionFrom={conditionFrom} inputs={inputs} />}
    </div>
  );
}

/** How long the Undo stays offered, as on the condition sheet. */
const UNDO_MS = 10_000;

/** The files left out of this run, by name, with Undo just after leaving them out (or ⌘Z) and a way to put them back. */
function LeftOutNotice({ folder, leftOut }: { folder: string; leftOut: readonly string[] }) {
  const { undo, restore, dismiss } = useFolderLeaveOut();
  const mine = undo?.folder === folder ? undo : null;
  useEffect(() => {
    if (!mine) return;
    const t = window.setTimeout(dismiss, UNDO_MS);
    return () => window.clearTimeout(t);
  }, [mine, dismiss]);
  useModKey("z", () => mine && restore());
  if (!leftOut.length) return null;
  return (
    <Notice>
      <span role="status">{mine ? `${mine.text}.` : `Left out of the run: ${listed(leftOut.map(basename))}.`}</span>
      <NoticeActions>
        <Button size="sm" onClick={() => (mine ? restore() : restore(folder, leftOut))}>
          {mine ? "Undo" : leftOut.length === 1 ? "Put it back" : "Put them back"}
        </Button>
      </NoticeActions>
    </Notice>
  );
}

function ConditionFromField({ param, value, onChange }: { param: Param; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={param.label} help="Every stack is analysed; this decides how they are grouped for the statistics." htmlFor="condition-from">
      <Select id="condition-from" value={value} onChange={(ev) => onChange(ev.target.value)}>
        {(param.choices ?? []).map((c) => (
          <option key={c} value={c}>
            {param.choice_labels?.[c] ?? c}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** Conditions by folder that would take stacks from more than one first folder ("day 1" of Control and of
    Treated): said, with the one click that groups by the folder above instead. */
function MixedNotice({ mixed, onGroupAbove }: { mixed: ReturnType<typeof useFolderInputs>["mixed"]; onGroupAbove: () => void }) {
  if (!mixed.length) return null;
  const first = mixed[0]!;
  const more = mixed.length > 1 ? ` (and ${mixed.length - 1} more)` : "";
  return (
    <Notice tone="warn" title="Conditions would mix folders">
      “{first.name}” holds stacks from {listed(first.from.map((f) => `“${f || "the folder itself"}”`))}
      {more}: grouped by the folder each file is in, they would be one condition.
      <NoticeActions>
        <Button size="sm" onClick={onGroupAbove}>
          Group by the folder above instead
        </Button>
      </NoticeActions>
    </Notice>
  );
}

/** Files named like a label image or mask: never left out or measured without a word; Run asks which. */
function LabelFilesNotice({ files }: { files: readonly Entry[] }) {
  const n = files.length;
  const beside = files.filter((f) => f.label_of).length;
  const one = n === 1;
  const now =
    beside === n
      ? `${one ? "It is" : "They are"} left out, each beside the image it labels`
      : beside === 0
        ? `${one ? "It is" : "They are"} counted as ${one ? "a sample" : "samples"}: no image ${one ? "it labels" : "they label"} is beside ${one ? "it" : "them"}`
        : `${beside} beside the image ${beside === 1 ? "it labels is" : "they label are"} left out; ${n - beside} counted as samples`;
  return (
    <Notice title={`${n} ${one ? "file looks" : "files look"} like ${one ? "a label image or mask" : "label images or masks"}`}>
      {`${listed(files.slice(0, 3).map((f) => f.name))}${n > 3 ? ` and ${n - 3} more` : ""}: ground truth for scoring, not samples. ${now}. Run asks whether to leave ${one ? "it" : "them"} out.`}
    </Notice>
  );
}

/** The folder's contents as the analysis will read them: a node per first sub-folder, counting its stacks at every level. */
function FolderTree({ folder, conditionFrom, inputs }: { folder: string; conditionFrom: string; inputs: ReturnType<typeof useFolderInputs> }) {
  const files = useFiles(folder);
  const subfolders = (files.data?.entries ?? []).filter((e) => e.kind === "folder").sort((a, b) => naturalCompare(a.name, b.name));
  const under = (f: string) => inputs.paths.filter((p) => p.startsWith(`${f}/`) || p.startsWith(`${f}\\`));
  const loose = inputs.paths.filter((p) => dirname(p) === folder);

  if (files.isError)
    return (
      <Notice tone="error" title={FOLDER_UNLISTED}>
        {files.error.message}
      </Notice>
    );
  if (files.isPending || inputs.pending)
    return (
      <div className={s.tree}>
        {[60, 48, 54].map((w) => (
          <Skeleton key={w} width={`${w}%`} height={14} />
        ))}
      </div>
    );
  if (inputs.stacks === 0)
    return <EmptyState title="Nothing to analyse here">This folder has no stacks or images, in it or in its sub-folders. Choose the folder that holds one sub-folder per condition.</EmptyState>;
  return (
    <ul className={s.tree} aria-label={`Contents of ${basename(folder)}`}>
      {subfolders.map((f, i) => (
        <SubFolder key={f.path} folder={folder} entry={f} paths={under(f.path)} color={conditionFrom === "parent" ? conditionSeries(subfolders.map((x) => x.name))[i]! : null} />
      ))}
      {loose.length > 0 && (
        <li className={s.node}>
          <span className={s.dot} aria-hidden="true" />
          <span className={s.nodeName}>Stacks directly in {basename(folder)}</span>
          <span className={s.count}>{loose.length}</span>
        </li>
      )}
    </ul>
  );
}

/** A first sub-folder: its stacks at every level, each named from there ("day 1 › s1.tif"); one the server
    cannot read is marked, with why and Leave it out (the run waits until it is). */
function SubFolder({ entry, paths, color, folder }: { entry: Entry; paths: string[]; color: number | null; folder: string }) {
  const unreadable = useUnreadable(paths);
  const leaveOut = useFolderLeaveOut((st) => st.leaveOut);
  return (
    <li className={s.node}>
      <span className={s.dot} style={color === null ? undefined : { background: seriesVar(color) }} aria-hidden="true" />
      <span className={s.nodeName}>{entry.name}</span>
      <span className={s.count}>{`${paths.length} ${paths.length === 1 ? "stack" : "stacks"}`}</span>
      {paths.length > 0 && (
        <ul className={s.files}>
          {paths.map((p) => {
            const why = unreadable.get(p);
            const name = p.slice(entry.path.length + 1).split(/[\\/]/).join(NEST_SEPARATOR);
            return (
              <li key={p} className={why === undefined ? s.file : s.fileBad} title={why === undefined ? undefined : `${basename(p)} cannot be read: ${why}`}>
                <KindIcon kind="volume" />
                {name}
                {why !== undefined && (
                  <>
                    {" "}
                    <span className={s.why}>cannot be read</span>{" "}
                    <Button size="sm" variant="quiet" onClick={() => leaveOut(folder, [p])} aria-label={`Leave out ${basename(p)}`}>
                      Leave it out
                    </Button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/** How many stacks a folder analysis will read: in the folder and every folder under it, as its command
    finds them, less those left out of the run (`leftOut`); their conditions by `conditionFrom`, those that would
    mix first folders, the first stack, and all of them. */
export function useFolderInputs(folder: string | null, analysis?: string, conditionFrom = "parent") {
  const tree = useQuery({ queryKey: keys.fillTree(folder ?? ""), queryFn: () => listTree(folder!), enabled: !!folder });
  const leftOut = useFolderLeftOut(folder);
  const listings = tree.data ? [tree.data.root, ...tree.data.subs] : [];
  const found = listings.flatMap((l) => l.entries.filter(readsEntry(analysis)).map((e) => e.path));
  const paths = found.filter((p) => !leftOut.includes(p)).sort((a, b) => naturalCompare(a, b));
  const names = folderConditions(paths, conditionFrom);
  const labelFiles = listings.flatMap((l) => l.entries.filter(labelEntry(analysis))).sort((a, b) => naturalCompare(a.path, b.path));
  return {
    /** The files named like a label image or mask: those with `label_of` are left out unless Run is told otherwise. */
    labelFiles,
    names,
    stacks: paths.length,
    conditions: names.length,
    pending: !!folder && tree.isPending,
    first: paths[0] ?? null,
    paths,
    leftOut: leftOut.filter((p) => found.includes(p)),
    mixed: folder ? mixedConditions(paths, folder, conditionFrom) : [],
  };
}
