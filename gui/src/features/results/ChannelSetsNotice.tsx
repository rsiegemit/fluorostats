import { useTable } from "@/api/hooks";
import { ROLE, type Run } from "@/api/types";
import { Notice } from "@/components";
import { isAnalysisId } from "@/lib/analyses";
import { channelSets, channelSetsSentence } from "@/lib/channelSets";
import { useSummarySpec } from "./hooks";
import { fileNamed } from "./summaryModel";

/** Conditions measured on different channels or stains (an immunostain beside a Live/Dead stain), said above the results: a winner
    among them may be the stain's, not the samples' (r13 walk-2 M4). Nothing when every condition shares one channel. */
export function ChannelSetsNotice({ run, className }: { run: Run; className?: string }) {
  const spec = useSummarySpec(isAnalysisId(run.tool) ? run.tool : null);
  const file = spec?.perSample ? fileNamed(run.files, spec.perSample) : null;
  const table = useTable(file?.path ?? null).data;
  if (!spec || !table) return null;
  const role = table.columns.indexOf("role");
  const rows = table.rows.filter((r) => role < 0 || r[role] !== ROLE.aux);
  const said = channelSetsSentence(channelSets(table.columns, rows, spec.groupColumn), false); // the title is its lead
  if (!said) return null;
  return (
    <div className={className}>
      <Notice tone="warn" title="Conditions measured on different channels or stains">
        {said}
      </Notice>
    </div>
  );
}
