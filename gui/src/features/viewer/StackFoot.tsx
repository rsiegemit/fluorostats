import { Notice, Spinner } from "@/components";
import type { Axis, StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { DepthSlider } from "./DepthSlider";
import type { Layout } from "./layout";
import { axisLength, niceScaleBar } from "./maths";
import type { PlanesState } from "./planes";
import type { View } from "./view";
import s from "./Viewer.module.css";

const STEP_LABEL: Record<Axis, string> = { z: "z", y: "y", x: "x" };

/** The axis the depth slider steps along, how many planes it has, and their spacing. */
export interface Step {
  axis: Axis;
  length: number;
  umPerStep: number;
}

interface FootProps {
  meta: StackMeta;
  layout: Layout;
  view: View | null;
  step: Step;
  mip: boolean;
  loading: boolean;
}

/** Under the 2D stage: the depth slider, the scale bar, where the plane sits in the stack, and a spinner while loading. */
export function StackFoot({ meta, layout, view, step, mip, loading }: FootProps) {
  const index = useApp((st) => st.index);
  const setIndex = useApp((st) => st.setIndex);
  const bar = view ? niceScaleBar(1 / view.zoom, 132) : null;
  return (
    <>
      {!mip && step.length > 1 && (
        <DepthSlider
          axis={step.axis}
          length={step.length}
          value={Math.min(index[step.axis], step.length - 1)}
          umPerStep={step.umPerStep}
          onChange={(i) => setIndex(step.axis, i)}
        />
      )}
      <div className={s.foot}>
        {bar && (
          <div className={s.scalebar} aria-label={`Scale bar ${bar.label}`}>
            <span className={s.scalebarLabel}>{bar.label}</span>
            <span className={s.scalebarBar} style={{ width: bar.px }} />
          </div>
        )}
        <span className={s.where}>
          {mip
            ? `Maximum projection of ${axisLength(meta.shape, layout.panes[0]!.axis)} planes`
            : step.length > 1
              ? `${STEP_LABEL[step.axis]} ${index[step.axis] + 1} of ${step.length}, ${(index[step.axis] * step.umPerStep).toFixed(1)} µm`
              : "Single plane"}
        </span>
        {loading && <Spinner size={14} className={s.footSpin} />}
      </div>
    </>
  );
}

interface AlertProps {
  channelCount: number;
  stageError: PlanesState["error"];
  saveError: string | null;
}

/** What needs the reader's attention over the stage: a plane that failed, a PNG that did not save, or no visible channel. */
export function StackAlert({ channelCount, stageError, saveError }: AlertProps) {
  const channels = useApp((st) => st.channels);
  const noneVisible = channels.length === channelCount && !channels.some((c) => c.visible);
  if (!stageError && !saveError && !noneVisible) return null;
  return (
    <div className={s.alert}>
      {stageError ? (
        <Notice tone="error" title="This plane could not be shown">
          {stageError.message}. Try another plane, or reopen the stack from the library.
        </Notice>
      ) : saveError ? (
        <Notice tone="error" title="The PNG was not saved">
          {saveError}
        </Notice>
      ) : (
        <Notice tone="info">All channels are hidden. Turn one on in the Display tab.</Notice>
      )}
    </div>
  );
}
