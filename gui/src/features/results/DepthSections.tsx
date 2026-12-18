import { useState, type ComponentProps } from "react";
import { TableScroll } from "./TableScroll";
import { CONDITION_MEANS } from "./GroupSummarySection";
import { useTable } from "@/api/hooks";
import type { Run, Table } from "@/api/types";
import { Notice, Segmented, Skeleton } from "@/components";
import { conditionColors, conditionSeries } from "@/lib/color";
import { boardColours } from "./board/useBoard";
import { asFinite, fmtNumber } from "@/lib/format";
import { metricInfo, metricValue, shownUnits } from "@/lib/metrics";
import { blankUse } from "./board/runFacts";
import { depthDrops, fitRows, fitVerdict, fitVerdictHelp, hasSurfaceDetail, stackCurves, type FitRow } from "./depthModel";
import { PROFILE_H, ProfileChart } from "./ProfileChart";
import { dashFor, fileNamed, groupOrder, PROFILE_AXES, profileSeries, type ProfileMeasure, type StripGroup, type SummarySpec } from "./summaryModel";
import s from "./SummaryTab.module.css";
import t from "./ContrastsTable.module.css";
import x from "./extras.module.css";

export type ProfileView = "mean" | "stacks";

/** Profiles as condition means or each stack's own: the switch every profile chart shares. */
export const PROFILE_VIEWS: { value: ProfileView; label: string }[] = [
  { value: "mean", label: CONDITION_MEANS },
  { value: "stacks", label: "Each stack" },
];

/** Group mean ± SEM against depth, or every stack's own curve, in either measure. */
export function ProfilesSection({ run, spec, order, control }: { run: Run; spec: SummarySpec; order: string[]; control: string | null }) {
  const [measure, setMeasure] = useState<ProfileMeasure>("normalized");
  const [view, setView] = useState<ProfileView>("mean");
  const means = useTable(fileNamed(run.files, spec.profiles ?? "")?.path ?? null);
  const stacksFile = spec.stackProfiles ? fileNamed(run.files, spec.stackProfiles) : null;
  // the stacks' own curves, also behind the means: where a condition's count drops with depth (r10 injection FA3)
  const stacks = useTable(stacksFile?.path ?? null);
  const source = view === "mean" ? means : stacks;
  return (
    <section className={s.section} aria-labelledby="profiles-title">
      <div className={s.sectionHead}>
        <h2 id="profiles-title" className={s.h2}>
          Depth profiles
        </h2>
        <div className={x.controls}>
          {stacksFile && (
            <Segmented
              label="Profiles shown"
              size="sm"
              value={view}
              onChange={setView}
              options={PROFILE_VIEWS}
            />
          )}
          {/* with no blank subtracted there is no background-subtracted profile to offer (r10 OOD L2) */}
          {blankUse(run.config) !== "none" && (
            <Segmented
              label="Profile measure"
              size="sm"
              value={measure}
              onChange={setMeasure}
              options={[
                { value: "normalized", label: "Relative to surface" },
                { value: "bg_subtracted", label: "Background-subtracted" },
              ]}
            />
          )}
        </div>
      </div>
      <p className={s.lede}>
        {view === "mean"
          ? "Mean of each condition's stacks at every depth." /* the band's key says "± SEM" (r13 aes X9) */
          : "One line per stack, coloured and patterned by condition, so a stack that behaves differently stands out."}
      </p>
      <div className={s.chartCard}>
        {source.isPending ? (
          <Skeleton height={PROFILE_H} />
        ) : source.isError ? (
          <p>{source.error.message}</p>
        ) : (
          <Profiles table={source.data} stacks={stacks.data ?? null} view={view} measure={measure} order={order} control={control} />
        )}
      </div>
    </section>
  );
}

function Profiles({ table, stacks, view, measure, order, control }: { table: Table; stacks: Table | null; view: ProfileView; measure: ProfileMeasure; order: string[]; control: string | null }) {
  const axis = PROFILE_AXES[measure];
  if (view === "mean") {
    const step = stepColour(order, control);
    const series = profileSeries(table, measure, order, control).map((sr) => ({ ...sr, color: step(sr.name) }));
    const drops = stacks ? depthDrops(stackCurves(stacks, measure, order, control), series.map((sr) => sr.name), series.map((sr) => sr.series), shownUnits("µm")) : undefined;
    return <ProfileChart series={series} axis={axis} drops={drops} />;
  }
  return <StackProfiles table={table} measure={measure} order={order} control={control} axis={axis} />;
}

/** One line per stack of a per-stack, per-depth table, coloured and patterned by condition, with one legend entry per condition. */
type StackProfilesProps = { table: Table; measure: string; order: string[]; control: string | null } & Omit<ComponentProps<typeof ProfileChart>, "series" | "legend">;

export function StackProfiles({ table, measure, order, control, ...chart }: StackProfilesProps) {
  const curves = stackCurves(table, measure, order, control);
  const groupCol = table.columns.indexOf("group");
  const groups = groupOrder(
    table.rows.map((r) => String(r[groupCol] ?? "")),
    order,
  );
  const colours = conditionSeries(groups, control, order);
  const step = stepColour(order, control);
  const legend = groups.map((name, i) => ({ name, series: colours[i]!, color: step(name), dash: dashFor(i), n: curves.filter((c) => c.series === colours[i]).length }));
  // each stack's curve in its condition's step of an ordered series, while each condition has a colour of its own
  const own = new Set(colours).size === colours.length;
  const byIndex = new Map(legend.map((l) => [l.series, l.color]));
  return <ProfileChart series={own ? curves.map((c) => ({ ...c, color: byIndex.get(c.series) })) : curves} legend={legend} {...chart} />;
}

/** A condition's colour as the board draws it (`boardColours`: its ramp step in an ordered series, its own colour past twelve), else none (its series token). */
function stepColour(order: readonly string[], control: string | null): (name: string) => string | undefined {
  const coloured = boardColours(order.map((name) => ({ name }) as StripGroup), order, control, {}, conditionColors);
  return (name) => coloured.find((g) => g.name === name)?.color || undefined;
}

/** "3 of 12 stacks", the samples counted as Methods counts them, and the extra fields apart: "(and 1 of 3 extra fields)" (r13 walk-1 L-5). */
export function ofStacks(some: readonly { aux: boolean }[], all: readonly { aux: boolean }[]): string {
  const [n, of] = [some.filter((r) => !r.aux).length, all.filter((r) => !r.aux).length];
  const [x, ofX] = [some.filter((r) => r.aux).length, all.filter((r) => r.aux).length];
  return `${n} of ${of} stack${of === 1 ? "" : "s"}${x ? ` (and ${x} of ${ofX} extra field${ofX === 1 ? "" : "s"})` : ""}`;
}

/** Each stack's exponential fit (λ, R², accepted or not) and surface detection, flagging stacks whose fit failed. */
export function FitSection({ table, order, config }: { table: Table; order: string[]; config: Run["config"] }) {
  const rows = fitRows(table, order);
  if (!rows.length || rows.every((r) => r.ok === null)) return null;
  // a λ beyond the stack is right-censored, not a failed fit: said apart from the fits that were rejected
  const beyond = rows.filter((r) => r.ok === false && r.lambdaBeyond?.side === "above");
  const failed = rows.filter((r) => r.ok === false && r.lambdaBeyond?.side !== "above");
  const threshold = asFinite((config?.resolved as { fit_r2_threshold?: unknown } | undefined)?.fit_r2_threshold);
  const surface = hasSurfaceDetail(rows);
  return (
    <section className={s.section} aria-labelledby="fit-title">
      <h2 id="fit-title" className={s.h2}>
        Fit quality per stack
      </h2>
      <p className={s.lede}>
        λ comes from an exponential fitted to each stack's profile. A fit is accepted only when it follows the profile closely
        {threshold !== null ? ` (R² at least ${fmtNumber(threshold)})` : ""} and gives a sensible λ; otherwise λ is left blank for that stack.
      </p>
      {beyond.length > 0 && (
        <Notice title={`λ lies beyond the stack in ${ofStacks(beyond, rows)}`}>
          {beyond.map((r) => r.stack).join(", ")}: the signal falls too little over the stack to measure λ, so it is longer than the stack is deep (right-censored, not missing). Compare
          the AUC, which is not censored.
        </Notice>
      )}
      {failed.length > 0 && (
        <Notice tone="warn" title={`The fit was rejected for ${ofStacks(failed, rows)}`}>
          {failed.map((r) => r.stack).join(", ")}: no λ for these stacks, so λ is summarised from the other stacks only. Their AUC is unaffected.
        </Notice>
      )}
      <TableScroll label="Fit per stack">
        <table className={t.table}>
          <FitHead surface={surface} />
          <tbody>
            {rows.map((r, i) => (
              <FitTableRow key={`${r.group}-${r.stack}-${i}`} row={r} surface={surface} threshold={threshold} />
            ))}
          </tbody>
        </table>
      </TableScroll>
    </section>
  );
}

function FitHead({ surface }: { surface: boolean }) {
  const head = (column: string) => {
    const info = metricInfo(column);
    return (
      <th scope="col" className={t.r} title={info.help}>
        {info.label}
        {info.unit ? ` (${info.unit})` : info.format === "percent" ? " (%)" : ""}
      </th>
    );
  };
  return (
    <thead>
      <tr>
        <th scope="col">Sample</th>
        <th scope="col">Condition</th>
        {head("lambda_um")}
        {head("lambda_r_squared")}
        <th scope="col">{metricInfo("lambda_fit_ok").label}</th>
        {surface && head("surface_offset_um")}
        {surface && head("surface_censored_fraction")}
      </tr>
    </thead>
  );
}

function FitTableRow({ row: r, surface, threshold }: { row: FitRow; surface: boolean; threshold: number | null }) {
  const cell = (column: string, v: number | null) => <td className={t.r}>{metricValue(metricInfo(column), v).value}</td>;
  return (
    <tr>
      <th scope="row">
        {r.stack}
        {r.aux ? " (extra field)" : ""}
      </th>
      <td>{r.group}</td>
      {/* a rejected λ is never shown as a measurement: its value is in the verdict, marked not used */}
      {cell("lambda_um", r.ok === false ? null : r.lambda)}
      {cell("lambda_r_squared", r.r2)}
      <td className={r.ok === false ? x.flag : undefined} title={fitVerdictHelp(r, threshold)}>
        {fitVerdict(r, threshold)}
      </td>
      {surface && cell("surface_offset_um", r.surfaceOffset)}
      {surface && cell("surface_censored_fraction", r.censored)}
    </tr>
  );
}
