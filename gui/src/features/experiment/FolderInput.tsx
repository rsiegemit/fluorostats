import { useState } from "react";
import { FolderSearch } from "lucide-react";
import { ICON } from "@/components/icon";
import type { Entry, Param } from "@/api/types";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useFiles } from "@/api/hooks";
import { Button, EmptyState, Field, Notice, Select, Skeleton } from "@/components";
import { basename } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import { KindIcon } from "@/features/library/FileList";
import { FOLDER_UNLISTED, naturalCompare } from "@/features/library/libraryModel";
import { conditionSeries, seriesVar } from "@/lib/color";
import s from "./FolderInput.module.css";

/**
 * What a folder analysis reads, as its command finds it (`cli.quant_inputs`): 3D network
 * only z-stacks, 2D coverage images too; never a preview beside a raw stack, nor a label image or mask.
 */
export const readsEntry = (analysis: string | undefined) => (e: Entry) => !e.derived && !e.labels && (e.kind === "volume" || (analysis !== "quant3d" && e.kind === "image"));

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
  const [picking, setPicking] = useState(!folder);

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
          start={folder}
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

      {folder && <FolderTree folder={folder} conditionFrom={conditionFrom} reads={readsEntry(analysis)} />}
    </div>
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

/** The folder's contents as the analysis will read them: a node per condition sub-folder. */
function FolderTree({ folder, conditionFrom, reads }: { folder: string; conditionFrom: string; reads: (e: Entry) => boolean }) {
  const files = useFiles(folder);
  const subfolders = (files.data?.entries ?? []).filter((e) => e.kind === "folder").sort((a, b) => naturalCompare(a.name, b.name));
  const loose = (files.data?.entries ?? []).filter(reads);

  if (files.isError)
    return (
      <Notice tone="error" title={FOLDER_UNLISTED}>
        {files.error.message}
      </Notice>
    );
  if (files.isPending)
    return (
      <div className={s.tree}>
        {[60, 48, 54].map((w) => (
          <Skeleton key={w} width={`${w}%`} height={14} />
        ))}
      </div>
    );
  if (subfolders.length === 0 && loose.length === 0)
    return <EmptyState title="Nothing to analyse here">This folder has no stacks or images. Choose the folder that holds one sub-folder per condition.</EmptyState>;
  return (
    <ul className={s.tree} aria-label={`Contents of ${basename(folder)}`}>
      {subfolders.map((f, i) => (
        <SubFolder key={f.path} entry={f} color={conditionFrom === "parent" ? conditionSeries(subfolders.map((x) => x.name))[i]! : null} reads={reads} />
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

function SubFolder({ entry, color, reads }: { entry: Entry; color: number | null; reads: (e: Entry) => boolean }) {
  const files = useFiles(entry.path);
  const inputs = (files.data?.entries ?? []).filter(reads).sort((a, b) => naturalCompare(a.name, b.name));
  return (
    <li className={s.node}>
      <span className={s.dot} style={color === null ? undefined : { background: seriesVar(color) }} aria-hidden="true" />
      <span className={s.nodeName}>{entry.name}</span>
      <span className={s.count}>{files.isPending ? "…" : `${inputs.length} ${inputs.length === 1 ? "stack" : "stacks"}`}</span>
      {inputs.length > 0 && (
        <ul className={s.files}>
          {inputs.map((e) => (
            <li key={e.path} className={s.file}>
              <KindIcon kind={e.kind} />
              {e.name}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** How many stacks a folder analysis will read: in the folder and one level down; the first of them, and all of them. */
export function useFolderInputs(folder: string | null, analysis?: string): { stacks: number; conditions: number; pending: boolean; first: string | null; names: string[]; paths: string[] } {
  const top = useFiles(folder);
  const subs = (top.data?.entries ?? []).filter((e) => e.kind === "folder");
  const lists = useQueries({ queries: subs.map((e) => ({ queryKey: keys.files(e.path), queryFn: () => api.files(e.path) })) });
  const inputs = [top, ...lists].map((q) => (q.data?.entries ?? []).filter(readsEntry(analysis)));
  const [loose = [], ...per] = inputs;
  // the conditions by folder (--condition-from parent), in the natural order the tree lists them
  const names = [...(loose.length && folder ? [basename(folder)] : []), ...subs.filter((_, i) => per[i]?.length).map((e) => e.name)].sort(naturalCompare);
  return {
    names,
    stacks: inputs.reduce((a, b) => a + b.length, 0),
    conditions: per.filter((p) => p.length).length + (loose.length ? 1 : 0),
    pending: !!folder && (top.isPending || lists.some((q) => q.isPending)),
    first: inputs.flat()[0]?.path ?? null,
    paths: inputs.flat().map((e) => e.path),
  };
}
