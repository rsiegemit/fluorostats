import { useState } from "react";
import { useTable } from "@/api/hooks";
import type { AnalysisId, Run } from "@/api/types";
import { Button, EmptyState, Notice, Segmented, Skeleton } from "@/components";
import { ContrastsTable } from "./ContrastsTable";
import { ProfileChart } from "./ProfileChart";
import { StripPlot } from "./StripPlot";
import {
  fileNamed,
  metricsFor,
  parseContrasts,
  profileSeries,
  smallestN,
  stripGroups,
  summarySpec,
  type MetricSpec,
  type ProfileMeasure,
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

/** The key measures per sample by condition, depth profiles, and the two-group tests. */
export function SummaryTab({ run, tool, onShowTables }: { run: Run; tool: AnalysisId | null; onShowTables: () => void }) {
  const spec = tool ? summarySpec(tool) : null;
  const perSample = spec ? fileNamed(run.files, spec.perSample) : null;
  const contrastsFile = fileNamed(run.files, "contrasts.csv");
  const profilesFile = spec?.profiles ? fileNamed(run.files, spec.profiles) : null;
  const table = useTable(perSample?.path ?? null);
  const contrasts = useTable(contrastsFile?.path ?? null);
  const profiles = useTable(profilesFile?.path ?? null);
  const [measure, setMeasure] = useState<ProfileMeasure>("normalized");
  const order = manifestOrder(run);

  if (!spec || !perSample) return <NoSummary tool={tool} spec={spec} onShowTables={onShowTables} />;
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

  const metrics = metricsFor(tool!, table.data.columns);
  const strips = metrics.map((m) => ({ metric: m, groups: stripGroups(table.data, spec, m.column, order) }));
  const minN = strips[0] ? smallestN(strips[0].groups) : Infinity;
  const nGroups = strips[0]?.groups.length ?? 0;

  return (
    <div className={s.page}>
      <SmallSamplesNotice minN={minN} />
      {profilesFile && <ProfilesSection profiles={profiles} measure={measure} onMeasure={setMeasure} order={order} />}
      <PerSampleSection strips={strips} />
      {contrastsFile && <ComparisonSection contrasts={contrasts} metrics={metrics} nGroups={nGroups} />}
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

interface ProfilesSectionProps {
  profiles: ReturnType<typeof useTable>;
  measure: ProfileMeasure;
  onMeasure: (measure: ProfileMeasure) => void;
  order: string[];
}

function ProfilesSection({ profiles, measure, onMeasure, order }: ProfilesSectionProps) {
  const series = profiles.data ? profileSeries(profiles.data, measure, order) : [];
  return (
    <section className={s.section} aria-labelledby="profiles-title">
      <div className={s.sectionHead}>
        <h2 id="profiles-title" className={s.h2}>
          Depth profiles
        </h2>
        <Segmented
          label="Profile measure"
          size="sm"
          value={measure}
          onChange={onMeasure}
          options={[
            { value: "normalized", label: "Relative to surface" },
            { value: "bg_subtracted", label: "Background-subtracted" },
          ]}
        />
      </div>
      <p className={s.lede}>Mean of each condition's primary stacks at every depth; the shaded band is ± one standard error.</p>
      <div className={s.chartCard}>
        {profiles.isPending ? <Skeleton height={300} /> : profiles.isError ? <p>{profiles.error.message}</p> : <ProfileChart series={series} measure={measure} />}
      </div>
    </section>
  );
}

function PerSampleSection({ strips }: { strips: { metric: MetricSpec; groups: StripGroup[] }[] }) {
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
      {strips.length === 0 ? (
        <p className={s.lede}>The per-sample table has none of the measures this summary charts; see the Tables tab.</p>
      ) : (
        <div className={s.grid}>
          {strips.map((st) => (
            <StripPlot key={st.metric.column} metric={st.metric} groups={st.groups} />
          ))}
        </div>
      )}
    </section>
  );
}

function ComparisonSection({ contrasts, metrics, nGroups }: { contrasts: ReturnType<typeof useTable>; metrics: MetricSpec[]; nGroups: number }) {
  const tests = contrasts.data ? parseContrasts(contrasts.data) : [];
  return (
    <section className={s.section} aria-labelledby="tests-title">
      <h2 id="tests-title" className={s.h2}>
        Comparison between conditions
      </h2>
      {contrasts.isPending ? (
        <Skeleton height={120} />
      ) : tests.length === 0 ? (
        <p className={s.lede}>
          {nGroups === 2
            ? "No test could be run (each condition needs at least two samples with a value)."
            : `Tests are run when an experiment has exactly two conditions; this one has ${nGroups}. Compare the conditions from the per-sample values above.`}
        </p>
      ) : (
        <ContrastsTable tests={tests} metrics={metrics} />
      )}
    </section>
  );
}
