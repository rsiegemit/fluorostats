import { Download } from "lucide-react";
import { TableScroll } from "./TableScroll";
import { ICON } from "@/components/icon";
import { api } from "@/api/client";
import { SaveLink } from "@/lib/host/SaveLink";
import type { AnalysisId, CommandId, CommandOutput, Run, RunFile, Table } from "@/api/types";
import { useAnalyses, useCommandCatalog, useCommandOutputs, useRun, useTable } from "@/api/hooks";
import { asFinite, dirname, listed, MISSING } from "@/lib/format";
import { useSummarySpec } from "./hooks";
import { EmptyState } from "@/components";
import { PlainTable, WithTable } from "./CommandTables";
import { AgreementSummary, ValidateSummary } from "./MethodsSummary";
import { CensoringNote, DepthNote, TrendSection, useSourceConditions, type Conditions } from "./TrendSection";
import { ContrastsTable } from "./ContrastsTable";
import { EffectChart } from "./EffectChart";
import { FoldChart, MeanForests, NeededChart, StatisticChart, WelchChart } from "./StatsCharts";
import { overallQs, testsVerdict, type OverallQ } from "./statsRows";
import { figureGroups, formatName, neededText, powerSeries, powerVerdict, samplesNeeded, smallestTried, stratifiedContrasts, type SamplesNeeded } from "./commandModel";
import { pilotCaveat } from "./board/plan";
import { figureTitle, savedName } from "./figures";
import { inRun, useRunSaveName } from "./runSaveName";
import { PowerChart, seriesName } from "./PowerChart";
import { columnSpec, fileNamed, orientContrasts, parseContrasts, type Contrast } from "./summaryModel";
import { tableTool } from "@/lib/analyses";
import st from "./SummaryTab.module.css";
import ct from "./ContrastsTable.module.css";
import s from "./CommandSummary.module.css";
import { PILOT_SAMPLES, columnLabel } from "@/lib/columnLabel";

type StatsView = "contrasts" | "welch" | "stratified" | "stouffer" | "srh" | "fold" | "mean" | "trend";
// How each stats analysis's tables are shown (a chart, then the table), in the order the
// command catalog lists them; which files they are, and their titles, are the catalog's.
const STATS_VIEWS: Record<string, StatsView[]> = {
  pairs: ["contrasts"],
  welch: ["welch"],
  stratified: ["stratified", "stouffer"],
  srh: ["srh"],
  bootstrap: ["fold", "mean"],
  trend: ["trend"],
};
const STATS_NOTES: Record<string, string> = { welch: "Assumes normally distributed values; run on request beside the Mann–Whitney tests." };

/** The stats tables a run wrote, each with its title and view, in the catalog's order; the trend's means table is the trend's own. */
function statsSections(outputs: readonly CommandOutput[], files: readonly RunFile[]) {
  return outputs.flatMap((o) => {
    const at = outputs.filter((x) => x.analysis === o.analysis).indexOf(o);
    const view = STATS_VIEWS[o.analysis ?? ""]?.[at];
    const file = fileNamed(files, o.file);
    return view && file ? [{ file, title: o.title, view, note: STATS_NOTES[o.analysis ?? ""] }] : [];
  });
}

/** The tests an answer may read: of a measure whose values do not compare between all samples (`notComparable`), only those of two conditions whose stacks reach one depth. */
const comparable = (tests: readonly Contrast[], conditions: Conditions) =>
  tests.filter((t) => {
    const column = t.window ? `${t.metric}_${t.window}` : t.metric;
    return !conditions.notComparable?.includes(column) || !!conditions.sameDepth?.(column, t.a, t.b);
  });

/** The tests the run whose table a side run read made itself (its comparisons table); none for a table of no run. */
function useOwnTests(config: Run["config"], tool: AnalysisId | null, afterRun: boolean | undefined): Contrast[] {
  const table = afterRun && typeof config?.table === "string" ? config.table : null;
  const files = useRun(table ? dirname(table) : null).data?.files ?? [];
  const spec = useSummarySpec(tool);
  const own = useTable(spec ? (fileNamed(files, spec.comparisons)?.path ?? null) : null).data;
  return own ? parseContrasts(own) : [];
}

/** A stats table as its chart and, beside it, the table itself. */
function StatsView({ table: t, title, view, tool, conditions, overall = [], own = [] }: { table: Table; title: string; view: Exclude<StatsView, "trend">; tool: AnalysisId | null; conditions: Conditions; overall?: OverallQ[]; own?: Contrast[] }) {
  if (view === "contrasts" || view === "stratified") {
    // read treated against control, in the compared run's order
    // a test chosen after its run (a side run on the run's table) is marked so, in every view of it
    const tests = orientContrasts(view === "stratified" ? stratifiedContrasts(t) : parseContrasts(t), conditions.order, conditions.control).map((c) => (conditions.afterRun ? { ...c, afterRun: true } : c));
    // each measure in the words of the analysis whose table was compared
    const metrics = [...new Set(tests.map((c) => c.metric))].map((m) => columnSpec(tool, m));
    return (
      <>
        {/* the pairs' answer leads with the test across all groups when it says more (S3); never beside stratified tests */}
        <p className={st.verdict}>{testsVerdict(comparable(tests, conditions), metrics, conditions.afterRun, view === "contrasts" ? overall.filter((o) => !conditions.notComparable?.includes(o.metric)) : [], own, tests)}</p>
        <EffectChart tests={tests} metrics={metrics} title={view === "stratified" ? "Cliff's δ within each stratum" : undefined} />
        <ContrastsTable tests={tests} metrics={metrics} caption={title} />
      </>
    );
  }
  if (view === "welch") {
    return (
      <>
        <WelchChart table={t} order={conditions.order} control={conditions.control} tool={tool} />
        <PlainTable table={t} caption={title} />
      </>
    );
  }
  return (
    <>
      {view === "fold" ? <FoldChart table={t} tool={tool} /> : view === "mean" ? <MeanForests table={t} tool={tool} /> : <StatisticChart table={t} kind={view} tool={tool} />}
      <PlainTable table={t} caption={title} />
    </>
  );
}

function StatsSection({ file, title, view, note, tool, conditions, omnibus = null, own }: { file: RunFile; title: string; view: Exclude<StatsView, "trend">; note?: string; tool: AnalysisId | null; conditions: Conditions; omnibus?: RunFile | null; own: Contrast[] }) {
  // the run's Kruskal–Wallis tests across all groups (omnibus.csv, three or more groups), read for the pairs' answer
  const overall = overallQs(useTable(omnibus?.path ?? null).data);
  return (
    <section className={st.section} aria-label={title}>
      <h2 className={st.h2}>{title}</h2>
      {note && <p className={st.lede}>{note}</p>}
      <WithTable file={file}>
        {(t) => (t.rows.length === 0 ? <p className={st.lede}>No comparison could be made.</p> : <StatsView table={t} title={title} view={view} tool={tool} conditions={conditions} overall={overall} own={own} />)}
      </WithTable>
    </section>
  );
}

function StatsSummary({ run }: { run: Run }) {
  const tool = tableTool(run.config, useAnalyses().data);
  const outputs = useCommandCatalog().data?.find((c) => c.id === "stats")?.outputs ?? [];
  const sections = statsSections(outputs, run.files);
  const trendMeans = outputs.filter((o) => o.analysis === "trend")[1];
  // the pairs analysis's second table: its test across all groups (`table_stats.ANALYSES`)
  const omnibusOut = outputs.filter((o) => o.analysis === "pairs")[1];
  const omnibus = omnibusOut ? fileNamed(run.files, omnibusOut.file) : null;
  const conditions = useSourceConditions(run.config, run.path);
  const own = useOwnTests(run.config, tool, conditions.afterRun);
  // the trend's own table, for why its λ was not tested (corr M6)
  const trendTests = sections.find((x) => x.view === "trend")?.file ?? null;
  if (sections.length === 0) return <EmptyState title="No statistics here">This run wrote none of the statistics tables.</EmptyState>;
  return (
    <div className={st.page}>
      <CensoringNote config={run.config} trend={trendTests} />
      <DepthNote conditions={conditions} tool={tool} />
      {sections.map((x) =>
        x.view === "trend" ? (
          <TrendSection key={x.file.path} title={x.title} tests={x.file} means={trendMeans ? fileNamed(run.files, trendMeans.file) : null} tool={tool} conditions={conditions} />
        ) : (
          <StatsSection key={x.file.path} {...x} view={x.view} tool={tool} conditions={conditions} omnibus={x.view === "contrasts" ? omnibus : null} own={own} />
        ),
      )}
    </div>
  );
}

function SamplesNeededTable({ rows }: { rows: SamplesNeeded[] }) {
  return (
    <TableScroll label="Samples needed">
      <table className={ct.table}>
        <caption className="visually-hidden">Samples needed</caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Comparison</th>
            <th scope="col" className={ct.r}>
              {PILOT_SAMPLES}
            </th>
            <th scope="col" className={ct.r}>
              {columnLabel("n_required", null)}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.metric}-${r.pair}`}>
              <th scope="row">{seriesName({ metric: r.metric, pair: r.pair, points: [] }, false)}</th>
              <td>{r.pair}</td>
              <td className={ct.r}>{r.pilot}</td>
              <td className={ct.r}>{r.needed !== null ? neededText(r).replace(/ per group$/, "") : `more than ${r.maxN ?? MISSING} (power ${r.powerAtMax === null ? MISSING : Math.round(r.powerAtMax * 100)} % there)`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function PowerSummary({ run }: { run: Run }) {
  const [curveName, summaryName] = useCommandOutputs("power");
  const curve = curveName ? fileNamed(run.files, curveName) : null;
  const summary = summaryName ? fileNamed(run.files, summaryName) : null;
  const target = typeof run.config?.target === "number" ? run.config.target : null;
  return (
    <div className={st.page}>
      <section className={st.section} aria-label="Samples needed">
        <h2 className={st.h2}>Samples needed</h2>
        <p className={st.lede}>
          The fewest samples per group at which a two-sided Mann–Whitney test detects the pilot's difference with
          {target !== null ? ` ${Math.round(target * 100)} %` : " the target"} power, from simulated experiments resampling the pilot table.
        </p>
        {summary && (
          <WithTable file={summary}>
            {(t) => {
              const rows = samplesNeeded(t, smallestTried(run.config?.ns));
              const caveat = pilotCaveat(rows.flatMap((r) => r.pilots));
              return (
                <>
                  <p className={st.verdict}>{powerVerdict(rows, target)}</p>
                  {caveat && <p className={st.lede}>{caveat}</p>}
                  <NeededChart rows={rows} target={target} />
                  <SamplesNeededTable rows={rows} />
                </>
              );
            }}
          </WithTable>
        )}
      </section>
      {curve && (
        // in a section like the one above, so it starts on the same x
        <section className={st.section} aria-label="Chance by samples per group">
          <WithTable file={curve}>{(t) => <PowerChart series={powerSeries(t)} target={target} />}</WithTable>
        </section>
      )}
    </div>
  );
}

/** Each file to save, as a button; a figure's file named by the figure's shown title (`savedName`). */
function DownloadLinks({ files, title = "" }: { files: RunFile[]; title?: string }) {
  const runName = useRunSaveName();
  return (
    <span className={s.links}>
      {files.map((f) => (
        <SaveLink key={f.path} className={s.link} href={api.rawUrl(f.path, true)} filename={inRun(runName, savedName(title, f.name))}>
          <Download {...ICON} aria-hidden="true" />
          {formatName(f)}
        </SaveLink>
      ))}
    </span>
  );
}

/** The figures, panels or renders a run wrote, each with its formats to download, and any mesh. */
function FigureSummary({ run }: { run: Run }) {
  const groups = figureGroups(run.files);
  const meshes = run.files.filter((f) => f.kind === "mesh");
  if (groups.length === 0 && meshes.length === 0) return <EmptyState title="No figures here">This run wrote no figure files.</EmptyState>;
  return (
    <div className={st.page}>
      <div className={s.figures}>
        {groups.map((g) => (
          <figure key={g.stem} className={s.figure}>
            {g.preview && <img className={s.image} src={api.rawUrl(g.preview.path)} alt={figureTitle(g.stem)} />}
            <figcaption className={s.caption}>
              <span className={s.stem}>{figureTitle(g.stem)}</span>
              <DownloadLinks files={g.formats} title={figureTitle(g.stem)} />
            </figcaption>
          </figure>
        ))}
      </div>
      {meshes.length > 0 && (
        <p className={s.mesh}>
          3D mesh, in µm: <DownloadLinks files={meshes} />
        </p>
      )}
    </div>
  );
}

/** What a join made: the rows that matched, those left out for having no match, and the columns it added (the joined table's beyond the first table's own). */
function JoinSummary({ run }: { run: Run }) {
  const [name] = useCommandOutputs("join");
  const joined = useTable((name && fileNamed(run.files, name)?.path) || null).data;
  const first = useTable(typeof run.config?.table === "string" ? run.config.table : null).data;
  const matched = asFinite(run.config?.rows_matched);
  const left = asFinite(run.config?.rows_unmatched);
  const added = joined && first ? joined.columns.filter((c) => !first.columns.includes(c)) : [];
  const rows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
  const leftOut = left ? `${rows(left)} without a match ${left === 1 ? "was" : "were"} left out` : "no row was left out for lack of a match";
  return (
    <div className={st.page}>
      <section className={st.section} aria-label="Joined table">
        <h2 className={st.h2}>Joined table</h2>
        <p className={st.verdict}>{matched === null ? "The two tables were joined." : `Matched ${rows(matched)}; ${leftOut}.`}</p>
        {added.length > 0 && <p className={st.lede}>{`Added the ${added.length === 1 ? "column" : "columns"} ${listed(added)}.`}</p>}
      </section>
    </div>
  );
}

/** The Summary of a table or stack command's run. */
export function CommandSummary({ run, tool }: { run: Run; tool: CommandId }) {
  if (tool === "stats") return <StatsSummary run={run} />;
  if (tool === "power") return <PowerSummary run={run} />;
  if (tool === "agreement") return <AgreementSummary run={run} />;
  if (tool === "validate") return <ValidateSummary run={run} />;
  if (tool === "join") return <JoinSummary run={run} />;
  return <FigureSummary run={run} />;
}
