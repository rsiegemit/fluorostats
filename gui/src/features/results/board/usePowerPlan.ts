import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useCommandOutputs, useRun, useTable } from "@/api/hooks";
import type { Job, JobIn } from "@/api/types";
import { isActive } from "@/features/jobs/jobModel";
import { markInPlace } from "@/features/jobs/inPlaceJobs";
import { powerSeries } from "../commandModel";
import { fileNamed, type MetricSpec } from "../summaryModel";
import type { Pair } from "./compare";
import { PLAN_N_BOOT, PLAN_TARGET, PLAN_UP_TO, planSizes, type CurvePoint, type PlanCorrection } from "./plan";
import { validityFilters } from "@/lib/metrics";
import type { Board } from "./useBoard";
import { isSecondary } from "./words";

export type PlanState = { status: "running"; job: Job | null } | { status: "failed"; message: string } | { status: "ready"; points: CurvePoint[] };

/** How often Plan asks after its simulation while it runs. */
const JOB_POLL_MS = 600;

/** The measures of the run that have a test with a p, as per-sample columns. */
const testedColumns = (board: Pick<Board, "tests" | "table">): string[] =>
  [...new Set(board.tests.filter((t) => t.p !== null).map((t) => (t.window ? `${t.metric}_${t.window}` : t.metric)))].filter((c) => board.table.columns.includes(c));

/** The tested measures of `column`'s own family: the main ones, or those switched on for the run, never both (r13 corr L13). */
export function familyColumns(board: Pick<Board, "tests" | "table" | "testsOf">, column: string): string[] {
  const apart = board.testsOf(column).some(isSecondary);
  return testedColumns({ table: board.table, tests: board.tests.filter((t) => isSecondary(t) === apart) });
}

/** A pair in the run's condition order, so that either way round it is one simulation (the same resamples, the same answer). */
export function canonicalPair(order: readonly string[], pair: Pair): Pair {
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
  const first = rank(pair.a) - rank(pair.b) || pair.a.localeCompare(pair.b);
  return first <= 0 ? pair : { a: pair.b, b: pair.a };
}

/**
 * The power command's job for one measure and pair: the rows the run's tests count
 * (no extra field, no value its validity column rejects) of the pair's two conditions
 * only (the command checks every group it is given has a pilot), in the run's order
 * with its first condition the reference, and the correction's level and switch.
 */
export function powerJob(board: Pick<Board, "tests" | "table" | "order" | "perSamplePath" | "spec">, metric: MetricSpec, pair: Pair, correction: PlanCorrection, upTo: number = PLAN_UP_TO[0]): JobIn {
  const tested = testedColumns(board);
  const metrics = correction.fdr && tested.includes(metric.column) ? tested : [metric.column];
  const { a, b } = canonicalPair(board.order, pair);
  const gi = board.table.columns.indexOf(board.spec.groupColumn);
  const groups = new Set([...board.order, ...board.table.rows.flatMap((r) => (gi >= 0 && r[gi] !== null && r[gi] !== undefined ? [String(r[gi])] : []))]);
  const others = [...groups].filter((g) => g !== a && g !== b).map((g) => `${board.spec.groupColumn}!=${g}`);
  const where = [...(board.table.columns.includes("role") ? ["role=primary"] : []), ...validityFilters(metrics, board.table.columns), ...others];
  return {
    kind: "power",
    // named as the panel reads it ("for 2 against 1"); the job itself keeps the run order (r12 walk-2 L32)
    label: `Plan sample size: ${metric.label}, ${pair.a} against ${pair.b}`,
    input_file: board.perSamplePath,
    // opened again (or after a restart), the plan reads the simulation already run
    reuse: true,
    params: {
      group: board.spec.groupColumn,
      metrics,
      reference: a,
      ns: planSizes(upTo).join(","),
      fdr: correction.fdr,
      alpha: correction.alpha,
      n_boot: PLAN_N_BOOT,
      target: PLAN_TARGET,
      ...(where.length && { where }),
    },
  };
}

/** The curve of `pair` among the command's curves (it names a pair "b vs a"). */
function pairCurve(table: Parameters<typeof powerSeries>[0], metric: string, pair: Pair): CurvePoint[] | null {
  const names = [`${pair.a} vs ${pair.b}`, `${pair.b} vs ${pair.a}`];
  return powerSeries(table).find((sr) => sr.metric === metric && names.includes(sr.pair))?.points ?? null;
}

/**
 * Plan sample size by running the power command (bootstrap resamples of this run's
 * samples) once per pair and correction, and reading its curve when it finishes.
 */
export function usePowerPlan(board: Board, metric: MetricSpec, pair: Pair | null, correction: PlanCorrection, upTo: number = PLAN_UP_TO[0]): PlanState {
  const queryClient = useQueryClient();
  const [curveName] = useCommandOutputs("power"); // power_curve.csv
  const job0 = pair ? powerJob(board, metric, pair, correction, upTo) : null;
  const key = job0 ? JSON.stringify(job0.params) : null;
  const [jobs, setJobs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!key || !pair || jobs[key]) return;
    let live = true;
    setError(null);
    api
      .submitJob(job0!)
      .then((job) => {
        markInPlace(job.id);
        if (live) setJobs((j) => ({ ...j, [key]: job.id }));
        void queryClient.invalidateQueries({ queryKey: keys.jobs });
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
    // the job depends only on the key; the board's identity changes every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const id = key ? jobs[key] : undefined;
  const job = useQuery({ queryKey: ["job", id], queryFn: () => api.job(id!), enabled: !!id, refetchInterval: (q) => (q.state.data && !isActive(q.state.data.status) ? false : JOB_POLL_MS) });
  const done = job.data?.status === "succeeded";
  const run = useRun(done ? job.data!.output_dir : null);
  const curveFile = run.data && curveName ? fileNamed(run.data.files, curveName) : null;
  const curve = useTable(curveFile?.path ?? null);
  if (error) return { status: "failed", message: error };
  if (job.data && !isActive(job.data.status) && !done) return { status: "failed", message: job.data.error ?? "" };
  const points = curve.data && pair ? pairCurve(curve.data, metric.column, pair) : null;
  if (points) return { status: "ready", points };
  if (done && (run.isError || (run.data && !curveFile) || curve.isError || (curve.data && !points))) return { status: "failed", message: "it wrote no curve for this pair" };
  return { status: "running", job: job.data ?? null };
}
