import { useMemo } from "react";
import type { DepthOut, PreviewOut, StackMeta } from "@/api/types";
import { fmtNumber } from "@/lib/format";
import { DepthChart } from "./DepthChart";
import { depthPoints } from "./depthGeometry";
import { LARGE_DIAMETER_UM } from "./requests";
import { aucRows, domainStats, lambdaText, quant3dView, surfaceRows, toStructures } from "./labels";
import { StatList } from "./StatList";
import { StructureTable } from "./StructureTable";
import s from "./Results.module.css";

export function DomainsResults({ out, meta }: { out: PreviewOut; meta: StackMeta | undefined }) {
  const structures = useMemo(() => toStructures(out.table), [out.table]);
  return (
    <>
      <StatList rows={domainStats(out.summary, LARGE_DIAMETER_UM)} label="Structures summary" />
      {structures.length > 0 && meta && (
        <div className={s.block}>
          <h4 className={s.subhead}>Each structure</h4>
          <StructureTable rows={structures} voxelZUm={meta.voxel_size_um[0]} nSlices={meta.shape[1]} />
        </div>
      )}
    </>
  );
}

export function Quant3DResults({ out }: { out: PreviewOut }) {
  const v = quant3dView(out.summary);
  return (
    <>
      <StatList rows={v.rows} label="Network and coverage" />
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
      {v.channel && <p className={s.note}>Measured on channel {v.channel}.</p>}
    </>
  );
}

export function DepthResults({ out }: { out: DepthOut }) {
  const points = useMemo(() => depthPoints(out), [out]);
  const auc = aucRows(out.auc);
  const lambda = lambdaText(out.fit);
  const surface = surfaceRows(out.surface);
  return (
    <>
      <DepthChart points={points} />
      <div className={s.block}>
        <h4 className={s.subhead}>Penetration constant λ</h4>
        {lambda.value !== null ? (
          <StatList rows={[{ key: "lambda", label: "λ", value: lambda.value, unit: "µm" }]} />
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
        <h4 className={s.subhead}>Gel surface</h4>
        {surface ? <StatList rows={surface} label="Gel surface" /> : <p className={s.note}>Depth is measured from the first slice of the stack.</p>}
      </div>
      <details className={s.details}>
        <summary>Profile values ({out.profile.depth_um.length} slices)</summary>
        <div className={s.tableScroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">Depth µm</th>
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
      </details>
    </>
  );
}
