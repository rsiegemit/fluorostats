import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useRun, useTable } from "@/api/hooks";
import type { Job, JobIn } from "@/api/types";
import { isActive } from "@/features/jobs/jobModel";
import { markInPlace } from "@/features/jobs/inPlaceJobs";
import { powerSeries } from "../commandModel";
import { fileNamed, type MetricSpec } from "../summaryModel";
import type { Pair } from "./compare";
import { PLAN_NS, type CurvePoint } from "./plan";
import type { Board } from "./useBoard";

export type PlanState = { status: "running"; job: Job | null } | { status: "failed"; message: string } | { status: "ready"; points: CurvePoint[] };

/** The power command's job for one measure and pair: the pair's second condition is the reference. */
export function powerJob(board: Board, metric: MetricSpec, pair: Pair, fdr: boolean): JobIn {
  const tested = [...new Set(board.tests.filter((t) => t.p !== null).map((t) => (t.window ? `${t.metric}_${t.window}` : t.metric)))].filter((c) => board.table.columns.includes(c));
  const metrics = fdr && tested.includes(metric.column) ? tested : [metric.column];
  const where = board.table.columns.includes("role") ? ["role=primary"] : [];
  return {
    kind: "power",
    label: `Plan sample size: ${metric.label}, ${pair.a} against ${pair.b}`,
    input_file: board.perSamplePath,
    // opened again (or after a restart), the plan reads the simulation already run
    reuse: true,
    params: { group: board.spec.groupColumn, metrics, reference: pair.b, ns: PLAN_NS, fdr, ...(where.length && { where }) },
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
export function usePowerPlan(board: Board, metric: MetricSpec, pair: Pair | null, fdr: boolean): PlanState {
  const queryClient = useQueryClient();
  const key = pair ? `${metric.column}\u0000${pair.a}\u0000${pair.b}\u0000${fdr}` : null;
  const [jobs, setJobs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!key || !pair || jobs[key]) return;
    let live = true;
    setError(null);
    api
      .submitJob(powerJob(board, metric, pair, fdr))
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
  const job = useQuery({ queryKey: ["job", id], queryFn: () => api.job(id!), enabled: !!id, refetchInterval: (q) => (q.state.data && !isActive(q.state.data.status) ? false : 600) });
  const done = job.data?.status === "succeeded";
  const run = useRun(done ? job.data!.output_dir : null);
  const curveFile = run.data ? fileNamed(run.data.files, "power_curve.csv") : null;
  const curve = useTable(curveFile?.path ?? null);
  if (error) return { status: "failed", message: error };
  if (job.data && !isActive(job.data.status) && !done) return { status: "failed", message: job.data.error ?? "The simulation stopped." };
  const points = curve.data && pair ? pairCurve(curve.data, metric.column, pair) : null;
  if (points) return { status: "ready", points };
  if (done && (run.isError || (run.data && !curveFile) || curve.isError || (curve.data && !points))) return { status: "failed", message: "The simulation wrote no curve for this pair." };
  return { status: "running", job: job.data ?? null };
}
