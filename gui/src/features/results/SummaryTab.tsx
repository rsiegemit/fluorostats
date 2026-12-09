import type { ReactNode } from "react";
import { useTable } from "@/api/hooks";
import type { AnalysisId, Run, Table } from "@/api/types";
import { Button, EmptyState, Notice, Skeleton } from "@/components";
import { TableActions } from "@/features/commands/TableActions";
import { ContrastsTable } from "./ContrastsTable";
import { FitSection, ProfilesSection } from "./DepthSections";
import { PartitionSection, SizesSection } from "./DomainsSections";
import { EffectChart } from "./EffectChart";
import { GroupSummarySection } from "./GroupSummarySection";
import { MetricPicker, useChosenMetrics } from "./MetricPicker";
import { SampleChart, SampleScatter } from "./SampleCharts";
import { ObjectsSection, RingsSection } from "./ObjectsSections";
import { ViabilityDepthSection, ViabilitySection } from "./ViabilitySections";
import {
  chartableMetrics,
  fileNamed,
  metricsFor,
  parseContrasts,
  smallestN,
  stripGroups,
  summarySpec,
  type MetricSpec,
  type StripGroup,
  type SummarySpec,
} from "./summaryModel";
import s from "./SummaryTab.module.css";

/** Condition names in manifest order, so each condition keeps its colour everywhere. */
function manifestOrder(run: Run): string[] {
  const groups = (run.config?.resolved as { groups?: unknown } | undefined)?.groups;
  if (!Array.isArray(groups)) return [];
  return groups.map((g) => (g && typeof g === "object" && "name" in g ? String((g as { name: unknown }).name) : "")).filter(Boolean);
}

/** The measures per sample by condition, the analysis's own views, and the tests between conditions. */
export function SummaryTab({ run, tool, onShowTables }: { run: Run; tool: AnalysisId | null; onShowTables: () => void }) {
  const spec = tool ? summarySpec(tool) : null;
  const perSample = spec ? fileNamed(run.files, spec.perSample) : null;
  const table = useTable(perSample?.path ?? null);

  if (!tool || !spec || !perSample) return <NoSummary tool={tool} spec={spec} onShowTables={onShowTables} />;
  if (table.isPending) {
    return (
      <div className={s.page}>
        <div className={s.grid}>
          <Skeleton height={260} />
          <Skeleton height={260} />
        </div>
      </div>
    );
  }
  if (table.isError) {
    return (
      <div className={s.page}>
        <Notice tone="error" title={`${spec.perSample} could not be read`}>
          {table.error.message}. Open it from the Tables tab or in a spreadsheet to check it.
        </Notice>
      </div>
    );
  }
  return <SummaryBody key={tool} run={run} tool={tool} spec={spec} table={table.data} />;
}

function SummaryBody({ run, tool, spec, table }: { run: Run; tool: AnalysisId; spec: SummarySpec; table: Table }) {
  const order = manifestOrder(run);
  const all = chartableMetrics(tool, table);
  const { chosen, shown, choose } = useChosenMetrics(tool, all, metricsFor(tool, table.columns));
  const strips = shown.map((m) => ({ metric: m, groups: stripGroups(table, spec, m.column, order) }));
  // Conditions and their sizes, whatever is charted (the label column: every row counts).
  const groups = stripGroups(table, spec, spec.labelColumn, order);
  const minN = groups.length ? smallestN(groups) : Infinity;

  return (
    <div className={s.page}>
      <SmallSamplesNotice minN={minN} />
      {spec.profiles && fileNamed(run.files, spec.profiles) && <ProfilesSection run={run} spec={spec} order={order} />}
      <PerSampleSection
        strips={strips}
        picker={<MetricPicker all={all} chosen={chosen} onChoose={choose} />}
        actions={<TableActions path={fileNamed(run.files, spec.perSample)!.path} />}
        scatter={<SampleScatter table={table} spec={spec} metrics={[...shown, ...all.filter((m) => !shown.includes(m))]} order={order} />}
      />
      <GroupSummarySection run={run} tool={tool} spec={spec} order={order} />
      <FitSection table={table} order={order} config={run.config} />
      <SizesSection run={run} tool={tool} spec={spec} order={order} />
      <PartitionSection run={run} spec={spec} order={order} />
      <ViabilitySection table={table} tool={tool} order={order} />
      <ViabilityDepthSection run={run} spec={spec} order={order} />
      <ObjectsSection run={run} tool={tool} spec={spec} order={order} />
      <RingsSection table={table} spec={spec} order={order} />
      <ComparisonSection run={run} spec={spec} metrics={all} nGroups={groups.length} />
    </div>
  );
}

function NoSummary({ tool, spec, onShowTables }: { tool: AnalysisId | null; spec: SummarySpec | null; onShowTables: () => void }) {
  return (
    <EmptyState
      title="No summary for this folder"
      action={
        <Button variant="secondary" onClick={onShowTables}>
          Show the tables
        </Button>
      }
    >
      {tool
        ? `The per-sample table (${spec?.perSample}) is missing, so there is nothing to chart. Its other tables and figures are still here.`
        : "This folder was not written by a FluoroStats analysis the summary knows. Its tables and figures are still here."}
    </EmptyState>
  );
}

function SmallSamplesNotice({ minN }: { minN: number }) {
  if (!(Number.isFinite(minN) && minN > 0 && minN < 5)) return null;
  return (
    <Notice tone="info" title={`Small samples: ${minN === 1 ? "a single sample" : `as few as ${minN} samples`} per condition`}>
      Treat these results as a description of what was measured. With so few samples per condition, p-values are weak evidence either
      way: a real difference can easily miss significance, and an apparent one can be chance. Report every sample (the dots), not only
      the means.
    </Notice>
  );
}

/** The per-sample strips, the measure picker, and what can be run on the per-sample table. */
function PerSampleSection({ strips, picker, actions, scatter }: { strips: { metric: MetricSpec; groups: StripGroup[] }[]; picker: ReactNode; actions: ReactNode; scatter: ReactNode }) {
  return (
    <section className={s.section} aria-labelledby="samples-title">
      <div className={s.sectionHead}>
        <h2 id="samples-title" className={s.h2}>
          Per sample
        </h2>
        <span className={s.key}>
          <span className={s.keyDot} aria-hidden="true" /> sample
          <span className={s.keyHollow} aria-hidden="true" /> extra field, not in the mean
          <span className={s.keyBar} aria-hidden="true" /> condition mean
        </span>
      </div>
      {picker}
      {actions}
      {strips.length === 0 ? (
        <p className={s.lede}>No measure is chosen, or the per-sample table has none of them; choose measures above, or see the Tables tab.</p>
      ) : (
        <div className={s.grid}>
          {strips.map((st) => (
            <SampleChart key={st.metric.column} metric={st.metric} groups={st.groups} />
          ))}
        </div>
      )}
      {scatter}
    </section>
  );
}

/** Why there are no test rows (every pair of conditions is tested when it can be). */
function noTestsText(nGroups: number): string {
  if (nGroups < 2) return "There is only one condition, so there is nothing to compare.";
  return "No test could be run (each condition needs at least two samples with a value).";
}

function ComparisonSection({ run, spec, metrics, nGroups }: { run: Run; spec: SummarySpec; metrics: MetricSpec[]; nGroups: number }) {
  const file = fileNamed(run.files, spec.comparisons);
  const contrasts = useTable(file?.path ?? null);
  if (!file) return null;
  const tests = contrasts.data ? parseContrasts(contrasts.data) : [];
  return (
    <section className={s.section} aria-labelledby="tests-title">
      <h2 id="tests-title" className={s.h2}>
        Comparison between conditions
      </h2>
      {contrasts.isPending ? (
        <Skeleton height={120} />
      ) : contrasts.isError ? (
        <p className={s.lede}>
          The tests ({spec.comparisons}) could not be read: {contrasts.error.message}.
        </p>
      ) : tests.length === 0 ? (
        <p className={s.lede}>{noTestsText(nGroups)}</p>
      ) : (
        <>
          <EffectChart tests={tests} metrics={metrics} />
          <ContrastsTable tests={tests} metrics={metrics} />
        </>
      )}
    </section>
  );
}
