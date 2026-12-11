import { MoreHorizontal } from "lucide-react";
import { ActionMenu, EmptyState, Notice, Section, Skeleton, Slider, Stat, Switch } from "@/components";
import { ICON } from "@/components/icon";
import { useMeta } from "@/api/hooks";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { ChannelControls } from "./ChannelControls";
import { stackFailure } from "./StackError";
import { failureText, isMissing } from "@/lib/missing";
import { describeCalibration } from "./maths";
import { useKindLabel } from "@/lib/kindLabel";
import { foundClasses, overlayKey, overlayName, overlayOpacity, useFoundClassNames } from "./overlayDisplay";
import s from "./DisplayPanel.module.css";
import { plainMessage } from "@/lib/plainMessage";
import { PLACEHOLDER } from "@/features/results/chartMargins";

/** The inspector's Display tab: facts about the open stack and how each channel is shown. */
export function DisplayPanel() {
  const path = useApp((st) => st.stackPath);
  const meta = useMeta(path);
  if (!path)
    return (
      <EmptyState title="Nothing to display yet">
        Open a stack from the library. Its channels, colours and contrast appear here.
      </EmptyState>
    );
  if (meta.isPending)
    return (
      <div className={s.loading} aria-busy="true">
        <Skeleton height={PLACEHOLDER.line} width="60%" />
        <Skeleton height={PLACEHOLDER.line} width="80%" />
        <Skeleton height={PLACEHOLDER.line} width="70%" />
        <Skeleton height={PLACEHOLDER.display.block} />
      </div>
    );
  if (meta.isError)
    return (
      <div className={s.loading}>
        <Notice tone="error" title="The stack could not be read">
          {isMissing(meta.error) ? `${failureText(meta.error, path)}.` : stackFailure(path, meta.error).message}
        </Notice>
      </div>
    );
  return <Loaded meta={meta.data} />;
}


function Loaded({ meta }: { meta: StackMeta }) {
  const channels = useApp((st) => st.channels);
  const update = useApp((st) => st.updateChannel);
  const cal = describeCalibration(meta.voxel_size_source, meta.shape[1]);
  const ready = channels.length === meta.channels.length;
  const safe = ready && channels.length === 2 && channels[0]!.color === "cyan" && channels[1]!.color === "yellow";

  return (
    <div>
      {/* name, size and voxel size are under the image already; the calibration only when it is not simply read from the file */}
      {(!cal.calibrated || meta.warnings.length > 0) && (
        <Section title="Stack">
          {!cal.calibrated && <Stat label="Calibration" value={<span className={s.uncal}>{cal.text}</span>} />}
          {meta.warnings.map((w) => (
            <Notice key={w} tone="warn" live>
              {plainMessage(w)}
            </Notice>
          ))}
        </Section>
      )}
      <Section
        title="Channels"
        actions={
          meta.channels.length === 2 &&
          ready && (
            // cyan and yellow stay distinct with every common kind of colour blindness, and neither looks like the analysis overlay
            <ActionMenu
              label="Channel colours"
              icon={<MoreHorizontal {...ICON} />}
              items={[
                {
                  key: "safe",
                  label: "Colour-blind safe (cyan + yellow)",
                  checked: safe,
                  onSelect: () => {
                    update(0, { color: "cyan" });
                    update(1, { color: "yellow" });
                  },
                },
              ]}
            />
          )
        }
      >
        {ready
          ? meta.channels.map((info) => <ChannelControls key={info.index} path={meta.path} info={info} display={channels[info.index]!} />)
          : <Skeleton height={PLACEHOLDER.display.panel} />}
      </Section>
      <OverlaySection />
    </div>
  );
}

/** The analysis overlay as a layer: show or hide it and set how strongly it covers the stack. */
function OverlaySection() {
  const overlay = useApp((st) => st.overlay);
  const setOverlay = useApp((st) => st.setOverlay);
  const kindLabel = useKindLabel();
  const label = overlay ? overlayName(overlay, kindLabel) : null;
  const names = useFoundClassNames(overlay);
  if (!overlay) return null;
  const set = (patch: Partial<typeof overlay>) => setOverlay({ ...overlay, ...patch });
  const classes = foundClasses(names);
  const key = overlayKey(names);
  return (
    <Section title="Analysis overlay">
      <div className={s.channelHead}>
        <Switch checked={overlay.visible} onChange={(visible) => set({ visible })} label="Show the analysis overlay" id="overlay-vis" />
        {classes.length === 1 && <span className={s.dot} style={{ background: `var(${classes[0]!.token})` }} aria-hidden="true" />}
        <label className={s.channelName} htmlFor="overlay-vis" title={label ?? undefined}>
          {label}
        </label>
      </div>
      {key.length > 0 && (
        <ul className={s.classKey} aria-label="Overlay colours">
          {key.map((c) => (
            <li key={c.name}>
              <span className={s.dot} style={{ background: c.swatch }} aria-hidden="true" />
              {c.name}
            </li>
          ))}
        </ul>
      )}
      <div className={overlay.visible ? s.gamma : `${s.gamma} ${s.dim}`}>
        <span className={s.sub}>Opacity</span>
        {/* in percent, as an opacity reads; stored as a fraction */}
        <Slider label="Overlay opacity" value={Math.round(overlayOpacity(overlay) * 100)} onChange={(pct) => set({ opacity: pct / 100 })} min={0} max={100} step={5} unit="%" integer ends={["see-through", "solid"]} />
      </div>
    </Section>
  );
}
