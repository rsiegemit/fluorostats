import { recordNoteLines } from "@/lib/dataNotes";
import { Fragment, type ReactNode } from "react";
import { Check, Copy, Download } from "lucide-react";
import { ICON } from "@/components/icon";
import { api } from "@/api/client";
import { SaveLink } from "@/lib/host/SaveLink";
import { SAVE_VERB } from "@/lib/download";
import { useAnalyses, useCommandCatalog, useJobs, useTable } from "@/api/hooks";
import { type Job, type Run } from "@/api/types";
import { Badge, Button, Disclosure, EmptyState, PathValue, type Tone } from "@/components";
import { jobStatusLabel, jobStatusTone, statusLabel } from "@/features/jobs/jobModel";
import { runHeading, useRunLabel } from "@/features/jobs/runLabel";
import { useKindLabel } from "@/lib/kindLabel";
import { asFinite, basename, dirname, MISSING } from "@/lib/format";
import { channelUsed } from "@/lib/channelName";
import { channelSets, channelSetsSentence } from "@/lib/channelSets";
import { imagedAtPhrase, pixelSizePhrase } from "@/lib/methodsScales";
import { useCopy } from "@/lib/useCopy";
import { RUN_RECORD, isAnalysisId, methodsParagraph, type RunFacts } from "@/lib/analyses";
import { methodsParts, methodsText } from "@/lib/methodsParts";
import { NO_TESTS, omnibusOf, rejectedFits, testedOf, type Omnibus, type Tested } from "@/lib/methods";
import { planar, readRecord, withChosenChannels, withoutLeftOut, type RecordView, type SkippedFile } from "@/lib/record";
import { fileNamed, parseContrasts, parseFailures } from "./summaryModel";
import { useSummarySpec } from "./hooks";
import { filesReadOf, stackNotes } from "./board/runFacts";
import { filesPerCondition } from "./board/findings";
import { countsTimePoints } from "./board/useBoard";
import type { Refused } from "@/lib/methodsCommands";
import { RepeatButton } from "./sweep/RepeatButton";
import { copyFailedByHand } from "@/lib/hostCopy";
import { exportName, useRunSaveName } from "./runSaveName";
import s from "./RecordTab.module.css";
import { APP_NAME } from "@/lib/appName";
import { primaryOnly } from "./tableCells";
import { trends } from "./trendModel";
import { sampleNoun } from "@/lib/sampleNoun";

/** The test and correction the run's comparisons table records, for its Methods paragraph; null until read, or for a run without
    one; `NO_TESTS` for a table that holds none (a header alone), so that Methods never claims a test the run did not save. */
function useRecordedTest(run: Run): Tested | null {
  const spec = useSummarySpec(isAnalysisId(run.tool) ? run.tool : null);
  const file = spec ? fileNamed(run.files, spec.comparisons) : null;
  const table = useTable(file?.path ?? null).data;
  if (!table) return null;
  const rows = parseContrasts(table);
  // a table that names no test but holds p values (an older format) is not "no tests": what the analysis runs by default
  return testedOf(rows) ?? (rows.some((r) => r.p !== null) ? null : NO_TESTS);
}

/** The omnibus test across all conditions the run recorded (its omnibus.csv), for its Methods; null for a run without one. */
function useRecordedOmnibus(run: Run): Omnibus | null {
  const spec = useSummarySpec(isAnalysisId(run.tool) ? run.tool : null);
  const file = spec?.omnibus ? fileNamed(run.files, spec.omnibus) : null;
  const table = useTable(file?.path ?? null).data;
  if (!table) return null;
  const [test, p, metric, reason, family] = ["test", "p", "metric", "reason", "family"].map((c) => table.columns.indexOf(c)) as [number, number, number, number, number];
  const text = (i: number, r: readonly unknown[]) => (i < 0 ? "" : String(r[i] ?? ""));
  return omnibusOf(table.rows.map((r) => ({ test: text(test, r), p: p < 0 ? null : asFinite(r[p]), metric: text(metric, r), reason: text(reason, r), family: text(family, r) })));
}

/** The measures a stats run's trend did not test, with why (its trend.csv), for its Methods; none for any other run. */
function useRefused(run: Run): Refused[] {
  const file = run.tool === "stats" ? run.files.find((f) => basename(f.name) === TREND_FILE) : undefined;
  const table = useTable(file?.path ?? null).data;
  return table ? trends(table).filter((tr) => tr.rhoP === null && tr.jtP === null).map((tr) => ({ metric: tr.metric, reason: tr.reason })) : [];
}

/** A stats run's trend tests (`table_stats`). */
const TREND_FILE = "trend.csv";

/** The files the run found and could not measure (its failures.csv), by name. */
function useSkipped(run: Run): SkippedFile[] {
  const spec = useSummarySpec(isAnalysisId(run.tool) ? run.tool : null);
  const file = spec?.failures ? fileNamed(run.files, spec.failures) : null;
  const table = useTable(file?.path ?? null).data;
  return table ? parseFailures(table).map((f) => ({ condition: f.condition, file: f.file })) : [];
}

/** The analyses, and every analysis and command a record's settings are labelled from. */
function useRecordCatalogs() {
  const { data: catalog } = useAnalyses();
  const { data: commands } = useCommandCatalog();
  return { catalog, labelled: [...(catalog ?? []), ...(commands ?? [])] };
}

/** How many of the run's measured stacks had λ beyond the depths sampled (right-censored), from its per-stack table; null for a
    run without λ, or until read. */
function usePerSampleFacts(run: Run): Pick<RunFacts, "censored" | "rejected" | "conditions" | "conditionFiles" | "fewestSlices" | "channelsUsed" | "mixedChannels" | "imagedAt" | "pixelSize"> & { usedChannels?: { live: string[]; dead: string[]; channel: string[] } } {
  const spec = useSummarySpec(isAnalysisId(run.tool) ? run.tool : null);
  const file = spec?.perSample ? fileNamed(run.files, spec.perSample) : null;
  const table = useTable(file?.path ?? null).data;
  // a table read only in part cannot be counted
  if (!spec || !table || table.truncated) return {};
  const { rows } = primaryOnly(table);
  const at = table.columns.indexOf("lambda_censored");
  const group = table.columns.indexOf(spec.groupColumn);
  const counts = new Map<string, number>();
  if (group >= 0) for (const r of rows) counts.set(String(r[group] ?? ""), (counts.get(String(r[group] ?? "")) ?? 0) + 1);
  // the Live/Dead channels each stack used, by name, in the order first met
  const named = (column: string) => {
    const i = table.columns.indexOf(column);
    return i < 0 ? [] : [...new Set(rows.map((r) => String(r[i] ?? "").trim()).filter(Boolean))];
  };
  const usedChannels = { live: named("live_channel_name"), dead: named("dead_channel_name"), channel: [...new Set(named("channel_used").map((v) => channelUsed(v) ?? v))] };
  const slices = table.columns.indexOf("n_slices");
  const counted = slices < 0 ? [] : rows.map((r) => Number(r[slices])).filter((n) => Number.isFinite(n) && n > 0);
  return {
    censored: at < 0 ? null : rows.filter((r) => r[at] === "above").length,
    rejected: rejectedFits(table.columns, rows),
    conditions: [...counts],
    // a time-lapse counted by time point: the files those time points are of (r14 corr M-C)
    ...(countsTimePoints(run) && group >= 0 ? { conditionFiles: [...filesPerCondition(table, spec.groupColumn, spec.labelColumn)] } : {}),
    fewestSlices: counted.length ? Math.min(...counted) : null,
    ...(usedChannels.channel.length ? { channelsUsed: usedChannels.channel } : {}),
    mixedChannels: channelSetsSentence(channelSets(table.columns, rows, spec.groupColumn)),
    imagedAt: imagedAtPhrase(table.columns, rows),
    pixelSize: pixelSizePhrase(table.columns, rows),
    ...(usedChannels.live.length || usedChannels.dead.length || usedChannels.channel.length ? { usedChannels } : {}),
  };
}

/** What a run's files are called: "image" for a run of single 2D images, as its header counts them (r14 ood L10), else "stack". */
function useFileNoun(run: Run): string {
  return sampleNoun(useAnalyses().data?.find((a) => a.id === run.tool), !!run.config && planar(run.config));
}

/** run_config.json in plain words, a methods paragraph to copy, and the record itself. */
export function RecordTab({ run }: { run: Run }) {
  const { catalog, labelled } = useRecordCatalogs();
  const job = useJobs().data?.find((j) => j.output_dir === run.path);
  // files the user left out (one that could not be read) are said as left out (`stackNotes`), never as blanks
  const config = withoutLeftOut(run.config, job?.left_out);
  const record = readRecord(config, labelled);
  const { usedChannels, ...perSample } = usePerSampleFacts(run);
  const methods = methodsParagraph(config, catalog, useRecordedTest(run), useSkipped(run), { leftOut: job?.left_out ?? [], ...(job?.left_out_why ? { leftOutWhy: job.left_out_why } : {}), omnibus: useRecordedOmnibus(run), refused: useRefused(run), ...perSample });
  const notes = stackNotes(job ?? {}, useFileNoun(run), filesReadOf(run.config));
  // what the run noted about its data (no pixel size, a time-lapse, a channel taken by position…), as its header says it
  const dataNotes = recordNoteLines(config);
  const { copy, copied, failed } = useCopy();

  const warning = (run as Run & { warning?: unknown }).warning;
  if (!record && typeof warning === "string" && warning) {
    return (
      <EmptyState title="The record could not be read">
        {warning} The settings and version that made these results are unknown; the tables and figures are still the run's own.
      </EmptyState>
    );
  }
  if (!record) {
    return (
      <EmptyState title="No record in this folder">
        There is no {RUN_RECORD} here, so the settings and version that made these results are unknown. Results from {APP_NAME}
        always write one; this folder may have been made by hand or copied without it.
      </EmptyState>
    );
  }

  return (
    <div className={s.page}>
      {notes.length > 0 && (
        <section aria-label="Stacks counted and left out">
          {notes.map((n) => (
            <p key={n} className={s.note}>
              {n}
            </p>
          ))}
        </section>
      )}
      {dataNotes.length > 0 && (
        <section aria-label="Notes on the data">
          {dataNotes.map((n) => (
            <p key={n} className={s.note}>
              {n}
            </p>
          ))}
        </section>
      )}
      <MethodsSection methods={methods} imaging={!TABLE_TOOLS.has(run.tool ?? "")} copied={copied} failed={failed} onCopy={() => void copy(methodsText(methods))} />
      <div className={s.columns}>
        <RunSection run={run} record={record} job={job} />
        <SettingsSection settings={withChosenChannels(record.settings, usedChannels ?? null, record.channelFlags)} repeat={<RepeatButton job={job ?? undefined} run={run} />} />
      </div>

      {record.conditions.length > 0 && <ConditionsSection conditions={record.conditions} root={record.datasetFolder ?? null} />}
      {record.inputs.length > 0 && <InputsSection inputs={record.inputs} />}
      {record.packages.length > 0 && <EnvironmentSection record={record} />}
    </div>
  );
}

/** The commands that read a table, not images: their Methods asks for no imaging details (r15 quant walk S5). */
const TABLE_TOOLS = new Set(["stats", "power", "figure", "agreement", "join"]);

function MethodsSection({ methods, imaging, copied, failed, onCopy }: { methods: string; imaging: boolean; copied: boolean; failed: boolean; onCopy: () => void }) {
  return (
    <section className={s.methods} aria-labelledby="methods-title">
      <div className={s.head}>
        <h2 id="methods-title" className={s.h2}>
          Methods paragraph
        </h2>
        <Button
          size="sm"
          variant="secondary"
          icon={copied ? <Check {...ICON} /> : <Copy {...ICON} />}
          onClick={onCopy}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      {methodsParts(methods).map((part) => (
        <p key={part} className={s.paragraph}>
          {part}
        </p>
      ))}
      <p className={s.small}>
        {failed
          ? copyFailedByHand()
          : `Written only from this run's record. Read it through${imaging ? ", and add your imaging details (microscope, objective, dyes)" : ""} before using it.`}
      </p>
    </section>
  );
}

/** The run's status in the one word every screen uses (`jobStatusLabel`): a run that wrote its tables but skipped files is Incomplete, here as in the run list. */
function runStatus(record: RecordView, job: Job | undefined, skipped: boolean): { label: string; tone: Tone } {
  if (job) return { label: jobStatusLabel(job), tone: jobStatusTone(job) };
  if (!record.complete) return { label: "Did not finish", tone: "warn" };
  return skipped ? { label: "Incomplete", tone: "warn" } : { label: statusLabel("succeeded"), tone: "ok" };
}

/** A repeat in words: the value it ran at, and the run it repeats by its name (its folder, to copy, when that run is not listed). */
function SweepFacts({ sweep }: { sweep: NonNullable<RecordView["sweep"]> }) {
  const parent = useJobs().data?.find((j) => j.output_dir === sweep.parent);
  const runName = useRunLabel();
  return (
    <>
      <Fact label="Repeated at">{sweep.at}</Fact>
      {sweep.parent && <Fact label="Repeat of">{parent ? runName(parent).title : <PathValue path={sweep.parent} />}</Fact>}
    </>
  );
}

function RunSection({ run, record, job }: { run: Run; record: RecordView; job: Job | undefined }) {
  const recordFile = fileNamed(run.files, RUN_RECORD);
  const runName = useRunSaveName(run.path || (recordFile ? dirname(recordFile.path) : ""));
  const failures = useSummarySpec(isAnalysisId(run.tool) ? run.tool : null)?.failures;
  const status = runStatus(record, job, !!failures && !!fileNamed(run.files, failures));
  const kindLabel = useKindLabel();
  return (
    <section aria-labelledby="run-title" className={s.block}>
      <h2 id="run-title" className={s.h2}>
        About this run
      </h2>
      <dl className={s.facts}>
        <Fact label="Analysis">
          <span title={record.tool ? `The command line's fluorostats ${record.tool}` : undefined}>{record.toolLabel}</span>
          {run.tool_inferred && <span className={s.muted}> (read from its tables: this older record does not name it)</span>}
        </Fact>
        <Fact label="Status">
          <Badge tone={status.tone}>{status.label}</Badge>
        </Fact>
        {/* the run's one name, as its header gives it (a side run's in full, never "Trend" alone: r14 paper L1); a
            folder this app did not run by its record */}
        {(job || record.title) && <Fact label="Title">{job ? runHeading(job, kindLabel(job.kind)) : record.title}</Fact>}
        {record.sweep && <SweepFacts sweep={record.sweep} />}
        <Fact label={`${APP_NAME} version`}>{record.version ?? "not recorded"}</Fact>
        {record.commit && <Fact label="Source revision">{record.commit}</Fact>}
        {record.python && <Fact label="Python">{record.python}</Fact>}
        {record.manifest && (
          <Fact label="Experiment file">
            <PathValue path={record.manifest} />
          </Fact>
        )}
        {/* Where these results are: the record's own output_dir can name the folder the
            manifest asked for rather than the one the run was told to write into. */}
        {/* the folder as a place (its path cut in the middle), never its bare name: "output" alone says nowhere (review r2 N12) */}
        <Fact label="Output folder">
          <PathValue path={run.path || record.outputDir || ""} show="path" />
        </Fact>
      </dl>
      {recordFile && (
        <SaveLink className={s.download} href={api.rawUrl(recordFile.path, true)} filename={exportName(runName, "record", RUN_RECORD)}>
          <Download {...ICON} aria-hidden="true" />
          {SAVE_VERB} record (JSON)
        </SaveLink>
      )}
    </section>
  );
}

function SettingsSection({ settings, repeat }: { settings: RecordView["settings"]; repeat: ReactNode }) {
  return (
    <section aria-labelledby="settings-title" className={s.block}>
      <div className={s.head}>
        <h2 id="settings-title" className={s.h2}>
          Settings
        </h2>
        {repeat}
      </div>
      {settings.length === 0 ? (
        <p className={s.muted}>No settings were changed from the defaults.</p>
      ) : (
        <dl className={s.facts}>
          {settings.map((st) => (
            <Fact key={st.key} label={st.label} hint={st.key}>
              {st.value}
            </Fact>
          ))}
        </dl>
      )}
    </section>
  );
}

/** A condition's blanks: one as its path; several one a line, under a count that opens them. Each is named within the
    dataset's folder ("blanks/b.tif"), its full path on hover; a blank outside it by its full path. */
function Blanks({ paths, root }: { paths: readonly string[]; root: string | null }) {
  const inRoot = (p: string) => (root && p.startsWith(`${root}/`) ? p.slice(root.length + 1) : p);
  if (paths.length === 0) return <span className={s.muted}>none</span>;
  if (paths.length === 1) return <Path path={inRoot(paths[0]!)} full={paths[0]} />;
  return (
    <Disclosure summary={`${paths.length} blanks`}>
      <ul>
        {paths.map((p) => (
          <li key={p}>
            <Path path={inRoot(p)} full={p} />
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

function ConditionsSection({ conditions, root }: { conditions: RecordView["conditions"]; root: string | null }) {
  // every condition with the same blanks: said once under the table, not repeated on each row
  const key = (c: RecordView["conditions"][number]) => [...c.background].sort().join("\u0000");
  const shared = conditions.length > 1 && conditions[0]!.background.length > 0 && conditions.every((c) => key(c) === key(conditions[0]!));
  return (
    <section aria-labelledby="conditions-title" className={s.block}>
      <h2 id="conditions-title" className={s.h2}>
        Conditions
      </h2>
      <table className={s.table}>
        <thead>
          <tr>
            <th scope="col">Condition</th>
            <th scope="col" className={s.r}>
              Samples
            </th>
            <th scope="col" className={s.r}>
              Extra fields
            </th>
            <th scope="col">Blank</th>
          </tr>
        </thead>
        <tbody>
          {conditions.map((c) => (
            <tr key={c.name}>
              <th scope="row">{c.name}</th>
              <td className={s.r}>{c.primary}</td>
              <td className={s.r}>{c.aux || MISSING}</td>
              <td>{shared ? <span className={s.muted}>Shared (see below)</span> : <Blanks paths={c.background} root={root} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {shared && (
        <div className={s.shared}>
          <span>{conditions[0]!.background.length === 1 ? "Every condition shares one blank:" : `Every condition shares the same ${conditions[0]!.background.length} blanks:`}</span>
          <Blanks paths={conditions[0]!.background} root={root} />
        </div>
      )}
    </section>
  );
}

function InputsSection({ inputs }: { inputs: RecordView["inputs"] }) {
  return (
    <section aria-labelledby="inputs-title" className={s.block}>
      <h2 id="inputs-title" className={s.h2}>
        Files read
      </h2>
      {inputs.map((group) => (
        <Disclosure
          key={group.label}
          defaultOpen={group.paths.length <= 12}
          summary={
            <>
              {group.label} <span className={s.muted}>{group.paths.length}</span>
            </>
          }
        >
          <ul>
            {group.paths.map((p) => (
              <li key={p}>
                <Path path={p} />
              </li>
            ))}
          </ul>
        </Disclosure>
      ))}
    </section>
  );
}

function EnvironmentSection({ record }: { record: RecordView }) {
  return (
    <section aria-labelledby="env-title" className={s.block}>
      <h2 id="env-title" className={s.h2}>
        Environment
      </h2>
      <dl className={s.env}>
        {record.packages.map(([name, version]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{version}</dd>
          </div>
        ))}
        {record.readers.map(([name, ok]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className={s.muted}>{ok ? "installed" : "not installed"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Fact({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className={s.fact}>
      <dt title={hint}>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A path: the name in full, its folder muted (the whole path on hover); it wraps after a "/", never inside a name. */
function Path({ path, full = path }: { path: string; full?: string }) {
  const name = basename(path);
  const folder = path.slice(0, Math.max(0, path.length - name.length));
  const parts = folder.split(/(?<=[\\/])/);
  return (
    <span className={s.path} title={full}>
      <span className={s.folder}>
        {parts.map((part, i) => (
          <Fragment key={i}>
            {part}
            <wbr />
          </Fragment>
        ))}
      </span>
      <span>{name}</span>
    </span>
  );
}
