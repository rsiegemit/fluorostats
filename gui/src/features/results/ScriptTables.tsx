import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useFiles } from "@/api/hooks";
import { Notice } from "@/components";
import { tableHref } from "@/features/commands/OpenTable";
import { FileList } from "@/features/library/FileList";
import { isTableName, sortEntries } from "@/features/library/libraryModel";
import { APP_NAME } from "@/lib/appName";
import { RUN_RECORD } from "@/lib/analyses";
import { basename } from "@/lib/format";

/**
 * A folder of tables with no run record (a script wrote it, not a run of this app): its tables, each opening on its own
 * page, under a notice that says so, never a folder that does not open (r14 walk-1 M-l). Nothing while the folder is
 * read; `fallback` (it is not a results folder) when it holds no table or cannot be listed.
 */
export function ScriptTables({ path, fallback }: { path: string; fallback: ReactNode }) {
  const navigate = useNavigate();
  const files = useFiles(path);
  const tables = sortEntries((files.data?.entries ?? []).filter((e) => e.kind !== "folder" && isTableName(e.name)));
  if (files.isPending) return null;
  if (tables.length === 0) return <>{fallback}</>;
  const n = tables.length;
  return (
    <>
      <Notice title={`Tables a script wrote (${n} ${n === 1 ? "table" : "tables"})`}>
        “{basename(path)}” has no run record ({RUN_RECORD}): a script wrote these tables, not a {APP_NAME} run, so there is no board, record or figures to show. Open a
        table to read it, chart it or compare its groups; any p-values in it are the script's, not tests {APP_NAME} ran.
      </Notice>
      <FileList entries={tables} label={`Tables in ${basename(path)}`} onOpen={(e) => navigate(tableHref(e.path))} />
    </>
  );
}
