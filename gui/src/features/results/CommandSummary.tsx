import type { ReactNode } from "react";
import { Download } from "lucide-react";
import { api } from "@/api/client";
import { useTable } from "@/api/hooks";
import type { CommandId, Run, RunFile, Table } from "@/api/types";
import { EmptyState, Notice, Skeleton } from "@/components";
import { ContrastsTable } from "./ContrastsTable";
import { EffectChart } from "./EffectChart";
import { FoldChart, MeanForests, NeededChart, StatisticChart } from "./StatsCharts";
import { figureGroups, formatName, powerSeries, samplesNeeded, stratifiedContrasts } from "./commandModel";
import { PowerChart, seriesName } from "./PowerChart";
import { fileNamed, parseContrasts } from "./summaryModel";
import { formatCell, typeColumns } from "./tableModel";
import st from "./SummaryTab.module.css";
import ct from "./ContrastsTable.module.css";
import s from "./CommandSummary.module.css";

/** A table a section reads, with its loading and error states. */
function WithTable({ file, children }: { file: RunFile; children: (t: Table) => ReactNode }) {
  const table = useTable(file.path);
  if (table.isPending) return <Skeleton height={120} />;
  if (table.isError)
    return (
      <Notice tone="error" title={`${file.name} could not be read`}>
        {table.error.message}
      </Notice>
    );
  return <>{children(table.data)}</>;
}

type StatsView = "contrasts" | "stratified" | "stouffer" | "srh" | "fold" | "mean";
// What `fluorostats stats` writes, in reading order, and how each is shown (a chart, then the table).
const STATS_FILES: { file: string; title: string; view: StatsView; note?: string }[] = [
  { file: "pairwise.csv", title: "Every pair of groups", view: "contrasts" },
  { file: "welch.csv", title: "Welch t-test (parametric)", view: "contrasts", note: "Assumes normally distributed values; run on request beside the Mann-Whitney tests." },
  { file: "stratified.csv", title: "Within each stratum", view: "stratified" },
  { file: "stouffer.csv", title: "Pooled across strata (Stouffer)", view: "stouffer" },
  { file: "scheirer_ray_hare.csv", title: "Two factors (Scheirer-Ray-Hare)", view: "srh" },
  { file: "bootstrap_fold_change.csv", title: "Fold change of the medians, with 95% bootstrap intervals", view: "fold" },
  { file: "bootstrap_mean.csv", title: "Group means, with 95% bootstrap intervals", view: "mean" },
];

/** A stats table as its chart and, beside it, the table itself. */
function StatsView({ table: t, view }: { table: Table; view: StatsView }) {
  if (view === "contrasts" || view === "stratified") {
    const tests = view === "stratified" ? stratifiedContrasts(t) : parseContrasts(t);
    return (
      <>
        <EffectChart tests={tests} metrics={[]} title={view === "stratified" ? "Cliff's δ within each stratum" : undefined} />
        <ContrastsTable tests={tests} metrics={[]} />
      </>
    );
  }
  return (
    <>
      {view === "fold" ? <FoldChart table={t} /> : view === "mean" ? <MeanForests table={t} /> : <StatisticChart table={t} kind={view} />}
      <PlainTable table={t} />
    </>
  );
}

/** A results table as written, without the columns that repeat one fact on every row (named below it). */
function PlainTable({ table }: { table: Table }) {
  const repeated = ["test", "correction", "method", "agg", "ci", "seed", "n_boot"].filter((c) => table.columns.includes(c));
  const cols = typeColumns(table).filter((c) => !repeated.includes(c.name));
  const facts = repeated.map((c) => `${c}: ${table.rows[0]?.[table.columns.indexOf(c)] ?? "—"}`);
  return (
    <div className={ct.wrap}>
      <div className={ct.scroll}>
        <table className={ct.table}>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c.name} scope="col" className={c.type === "number" ? ct.r : undefined}>
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i}>
                {cols.map((c) => (
                  <td key={c.name} className={c.type === "number" ? ct.r : undefined}>
                    {formatCell(r[c.index], c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {facts.length > 0 && <p className={s.facts}>{facts.join("; ")}</p>}
    </div>
  );
}

function StatsSection({ file, title, view, note }: { file: RunFile; title: string; view: StatsView; note?: string }) {
  return (
    <section className={st.section} aria-label={title}>
      <h2 className={st.h2}>{title}</h2>
      {note && <p className={st.lede}>{note}</p>}
      <WithTable file={file}>
        {(t) => (t.rows.length === 0 ? <p className={st.lede}>No comparison could be made.</p> : <StatsView table={t} view={view} />)}
      </WithTable>
    </section>
  );
}

function StatsSummary({ run }: { run: Run }) {
  const present = STATS_FILES.flatMap((x) => {
    const file = fileNamed(run.files, x.file);
    return file ? [{ ...x, file }] : [];
  });
  if (present.length === 0) return <EmptyState title="No statistics here">This run wrote none of the statistics tables.</EmptyState>;
  return (
    <div className={st.page}>
      {present.map((x) => (
        <StatsSection key={x.file.path} {...x} />
      ))}
    </div>
  );
}

function SamplesNeededTable({ table }: { table: Table }) {
  const rows = samplesNeeded(table);
  return (
    <div className={ct.scroll}>
      <table className={ct.table}>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Comparison</th>
            <th scope="col" className={ct.r}>
              Pilot samples
            </th>
            <th scope="col" className={ct.r}>
              Samples needed per group
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.metric}-${r.pair}`}>
              <th scope="row">{seriesName({ metric: r.metric, pair: r.pair, points: [] }, false)}</th>
              <td>{r.pair}</td>
              <td className={ct.r}>{r.pilot}</td>
              <td className={ct.r}>{r.needed !== null ? r.needed : `more than ${r.maxN ?? "—"} (power ${r.powerAtMax === null ? "—" : Math.round(r.powerAtMax * 100)} % there)`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PowerSummary({ run }: { run: Run }) {
  const curve = fileNamed(run.files, "power_curve.csv");
  const summary = fileNamed(run.files, "power_summary.csv");
  const target = typeof run.config?.target === "number" ? run.config.target : null;
  return (
    <div className={st.page}>
      <section className={st.section} aria-label="Samples needed">
        <h2 className={st.h2}>Samples needed</h2>
        <p className={st.lede}>
          The fewest samples per group at which a two-sided Mann-Whitney test detects the pilot's difference with
          {target !== null ? ` ${Math.round(target * 100)} %` : " the target"} power, from simulated experiments resampling the pilot table.
        </p>
        {summary && (
          <WithTable file={summary}>
            {(t) => (
              <>
                <NeededChart rows={samplesNeeded(t)} target={target} />
                <SamplesNeededTable table={t} />
              </>
            )}
          </WithTable>
        )}
      </section>
      {curve && <WithTable file={curve}>{(t) => <PowerChart series={powerSeries(t)} target={target} />}</WithTable>}
    </div>
  );
}

function DownloadLinks({ files }: { files: RunFile[] }) {
  return (
    <span className={s.links}>
      {files.map((f) => (
        <a key={f.path} className={s.link} href={api.rawUrl(f.path, true)} download={f.name}>
          <Download size={13} strokeWidth={1.75} aria-hidden="true" />
          {formatName(f)}
        </a>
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
            {g.preview && <img className={s.image} src={api.rawUrl(g.preview.path)} alt={g.stem} />}
            <figcaption className={s.caption}>
              <span className={s.stem}>{g.stem}</span>
              <DownloadLinks files={g.formats} />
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

/** The Summary of a table or stack command's run. */
export function CommandSummary({ run, tool }: { run: Run; tool: CommandId }) {
  if (tool === "stats") return <StatsSummary run={run} />;
  if (tool === "power") return <PowerSummary run={run} />;
  return <FigureSummary run={run} />;
}
