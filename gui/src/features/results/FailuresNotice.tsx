import { useTable } from "@/api/hooks";
import type { AnalysisId, Run } from "@/api/types";
import { Notice } from "@/components";
import { fileNamed, parseFailures } from "./summaryModel";
import { useSummarySpec } from "./hooks";
import x from "./extras.module.css";

/** A run that skipped files says so above every view, naming each file and why (failures.csv). */
export function FailuresNotice({ run, tool, className }: { run: Run; tool: AnalysisId | null; className?: string }) {
  const name = useSummarySpec(tool)?.failures;
  const file = name ? fileNamed(run.files, name) : null;
  const table = useTable(file?.path ?? null);
  if (!file) return null;
  const failures = table.data ? parseFailures(table.data) : [];
  const n = failures.length;
  const title = n
    ? `Incomplete: ${n === 1 ? "1 file" : `${n} files`} could not be measured`
    : "Incomplete: some files could not be measured";
  return (
    <div className={className}>
      <Notice tone="warn" title={title}>
        <p>
          Every table, chart and test here leaves {n === 1 ? "this file" : "these files"} out. Fix or remove{" "}
          {n === 1 ? "it" : "them"} and run the analysis again to include {n === 1 ? "it" : "them"}.
        </p>
        {table.isError && <p>The list of files ({name}) could not be read: {table.error.message}.</p>}
        {n > 0 && (
          <ul className={x.failures} aria-label="Files not measured">
            {failures.map((f, i) => (
              <li key={`${f.condition}/${f.file}-${i}`}>
                <span className={x.file}>{f.condition ? `${f.condition}/${f.file}` : f.file}</span>
                <span>{f.error || "no reason recorded"}</span>
              </li>
            ))}
          </ul>
        )}
      </Notice>
    </div>
  );
}
