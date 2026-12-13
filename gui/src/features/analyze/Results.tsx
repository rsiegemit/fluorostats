import { useMemo, type ReactNode } from "react";
import type { AnalysisId, DepthOut, PreviewOut, StackMeta } from "@/api/types";
import { Disclosure } from "@/components";
import { channelUsed } from "@/lib/channelName";
import { fmtNumber } from "@/lib/format";
import { shownUnits } from "@/lib/metrics";
import { DepthChart, surfaceSlicesUsed } from "./DepthChart";
import { depthPoints } from "./depthGeometry";
import { ScatterChart } from "@/features/results/ScatterChart";
import { SURFACE_SLICE_NOTE, aucRows, besideReadout, constantText, diffuseCaution, domainStats, lambdaText, measuredRows, quant3dView, structurePoints, surfaceRows, toStructures } from "./labels";
import { StatList } from "./StatList";
import { StructureTable } from "./StructureTable";
import { isProfile, type PreviewResult } from "./usePreview";
import s from "./Results.module.css";

type FoundView = (props: { out: PreviewOut; meta: StackMeta | undefined }) => ReactNode;

/** A preview result in its analysis's view; a depth profile has its own. */
export function PreviewResults({ result, meta, nSurface }: { result: PreviewResult; meta: StackMeta | undefined; nSurface?: number | null }) {
  // the slices the profile was normalised to on this stack: fewer than asked on a stack of no more (r15 ood L8)
  if (isProfile(result.out)) return <DepthResults out={result.out} nSurface={surfaceSlicesUsed(nSurface, meta?.shape[1])} />;
  const View = FOUND_VIEWS[result.kind];
  return View ? <View out={result.out} meta={meta} /> : null;
}

function DomainsResults({ out, meta }: { out: PreviewOut; meta: StackMeta | undefined }) {
  const structures = useMemo(() => toStructures(out.table), [out.table]);
  return (
    <>
      <StatList rows={besideReadout("domains", domainStats(out.summary))} label="Structures summary" />
      {structures.length > 0 && meta && (
        <div className={s.block}>
          <h4 className={s.subhead}>Each structure</h4>
          <ScatterChart
            title="Size against depth"
            help="Each structure found in this stack: its equivalent diameter and its depth below the surface."
            things="structures"
            groups={structurePoints(structures)}
            x={{ label: "Diameter", format: "number", unit: shownUnits("µm") }}
            y={{ label: "Depth", format: "number", unit: shownUnits("µm") }}
          />
          <StructureTable rows={structures} voxelZUm={meta.voxel_size_um[0]} nSlices={meta.shape[1]} />
        </div>
      )}
    </>
  );
}

function Quant3DResults({ out }: { out: PreviewOut }) {
  const v = quant3dView(out.summary);
  const caution = diffuseCaution(out.summary);
  return (
    <>
      <StatList rows={besideReadout("quant3d", v.rows)} label="Network and coverage" />
      {caution && <p className={s.note}>{caution}</p>}
      {v.skeleton.length > 0 && (
        <div className={s.block}>
          <h4 className={s.subhead}>Network branches</h4>
          <StatList rows={v.skeleton} label="Network branches" />
        </div>
      )}
      {v.other.length > 0 && (
        <div className={s.block}>
          <h4 className={s.subhead}>Other measurements</h4>
          <StatList rows={v.other} label="Other measurements" />
        </div>
      )}
      {v.channel && <p className={s.note}>Measured on {v.channel}.</p>}
    </>
  );
}

function Quant2DResults({ out }: { out: PreviewOut }) {
  const channel = channelUsed(out.summary.channel_used);
  return (
    <>
      <StatList rows={besideReadout("quant2d", measuredRows(out.summary, "quant2d"))} label="Coverage" />
      {channel && <p className={s.note}>Measured on {channel}.</p>}
    </>
  );
}

function ViabilityResults({ out, meta }: { out: PreviewOut; meta: StackMeta | undefined }) {
  const { live_channel_name: live, dead_channel_name: dead } = out.summary;
  // a single plane has no projection to speak of
  const stack = (meta?.shape[1] ?? 2) > 1;
  return (
    <>
      <StatList rows={besideReadout("viability", measuredRows(out.summary, "viability"))} label="Live and dead" />
      {typeof live === "string" && typeof dead === "string" && (
        <p className={s.note}>
          Live channel {live}, dead channel {dead}.{stack && " Coverage is measured on the maximum projection, as the run does."}
        </p>
      )}
    </>
  );
}

function DepthResults({ out, nSurface }: { out: DepthOut; nSurface?: number | null }) {
  const points = useMemo(() => depthPoints(out), [out]);
  const auc = aucRows(out);
  const lambda = lambdaText(out.fit, out.r2_threshold);
  const surface = surfaceRows(out.surface);
  const flat = constantText(out.constant);
  if (flat) return <p className={s.note}>{flat}</p>;
  return (
    <>
      <DepthChart points={points} nSurface={nSurface} />
      <div className={s.block}>
        <h4 className={s.subhead}>Penetration constant λ</h4>
        {lambda.value !== null ? (
          <StatList rows={[{ key: "lambda", label: "λ", value: lambda.value, unit: shownUnits("µm") }]} />
        ) : null}
        <p className={s.note}>{lambda.explanation}</p>
      </div>
      <div className={s.block}>
        <h4 className={s.subhead}>Area under the curve</h4>
        <StatList rows={auc} label="Area under the normalised curve" />
        {auc
          .filter((r) => r.caveat)
          .map((r) => (
            <p key={r.key} className={s.note}>
              {r.label}: {r.caveat}
            </p>
          ))}
      </div>
      <div className={s.block}>
        <h4 className={s.subhead}>Sample surface</h4>
        {surface ? <StatList rows={surface} label="Sample surface" /> : <p className={s.note}>Depth is measured from the first slice of the stack.</p>}
        {surface && <p className={s.note}>{SURFACE_SLICE_NOTE}</p>}
      </div>
      <Disclosure summary={`Profile values (${out.profile.depth_um.length} slices)`}>
        <div className={s.tableScroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">Depth {shownUnits("µm")}</th>
                <th scope="col">Raw</th>
                <th scope="col">Minus blank</th>
                <th scope="col">Normalised</th>
              </tr>
            </thead>
            <tbody>
              {out.profile.depth_um.map((d, i) => (
                <tr key={d}>
                  <td>{fmtNumber(d)}</td>
                  <td>{fmtNumber(out.profile.raw_mean[i])}</td>
                  <td>{fmtNumber(out.profile.bg_subtracted[i])}</td>
                  <td>{fmtNumber(out.profile.normalized[i], 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
    </>
  );
}

/** How each analysis shows what its preview found. */
const FOUND_VIEWS: Partial<Record<AnalysisId, FoundView>> = { domains: DomainsResults, quant3d: Quant3DResults, quant2d: Quant2DResults, viability: ViabilityResults };
