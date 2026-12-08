import { SlidersHorizontal } from "lucide-react";
import { Button, EmptyState, Notice, Section, Skeleton, Slider, Stat, Switch } from "@/components";
import { useMeta } from "@/api/hooks";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { fmtNumber } from "@/lib/format";
import { ChannelControls } from "./ChannelControls";
import { describeCalibration } from "./maths";
import { useKindLabel } from "@/lib/kindLabel";
import { overlayName, overlayOpacity } from "./overlayDisplay";
import s from "./DisplayPanel.module.css";

/** The inspector's Display tab: facts about the open stack and how each channel is shown. */
export function DisplayPanel() {
  const path = useApp((st) => st.stackPath);
  const meta = useMeta(path);
  if (!path)
    return (
      <EmptyState icon={<SlidersHorizontal size={20} strokeWidth={1.75} />} title="Nothing to display yet">
        Open a stack from the library. Its channels, colours and contrast appear here.
      </EmptyState>
    );
  if (meta.isPending)
    return (
      <div className={s.loading} aria-busy="true">
        <Skeleton height={14} width="60%" />
        <Skeleton height={14} width="80%" />
        <Skeleton height={14} width="70%" />
        <Skeleton height={96} />
      </div>
    );
  if (meta.isError)
    return (
      <div className={s.loading}>
        <Notice tone="error" title="The stack could not be read">
          {meta.error.message}
        </Notice>
      </div>
    );
  return <Loaded meta={meta.data} />;
}

const fmtUm = (v: number) => fmtNumber(v, v < 1 ? 3 : 2);

function Loaded({ meta }: { meta: StackMeta }) {
  const channels = useApp((st) => st.channels);
  const update = useApp((st) => st.updateChannel);
  const [, nz, ny, nx] = meta.shape;
  const [vz, vy, vx] = meta.voxel_size_um;
  const cal = describeCalibration(meta.voxel_size_source);
  const ready = channels.length === meta.channels.length;
  const safe = ready && channels.length === 2 && channels[0]!.color === "cyan" && channels[1]!.color === "yellow";

  return (
    <div>
      <Section title="Stack">
        <Stat label="Name" value={<span className={s.name} title={meta.path}>{meta.name}</span>} />
        <Stat label="Size" value={`${nx} × ${ny} × ${nz}`} unit="px" />
        <Stat label="Voxel size" value={`${fmtUm(vx)} × ${fmtUm(vy)} × ${fmtUm(vz)}`} unit="µm" hint="x × y × z" />
        <Stat label="Calibration" value={<span className={cal.calibrated ? undefined : s.uncal}>{cal.text}</span>} />
        {meta.warnings.map((w) => (
          <Notice key={w} tone="warn">
            {w}
          </Notice>
        ))}
      </Section>
      <Section title="Channels" count={meta.channels.length}>
        {meta.channels.length === 2 && ready && !safe && (
          <Button
            size="sm"
            title="Cyan and yellow stay distinct with every common kind of colour blindness, and neither looks like the analysis overlay"
            onClick={() => {
              update(0, { color: "cyan" });
              update(1, { color: "yellow" });
            }}
          >
            Colour-blind safe (cyan + yellow)
          </Button>
        )}
        {ready
          ? meta.channels.map((info) => <ChannelControls key={info.index} path={meta.path} info={info} display={channels[info.index]!} />)
          : <Skeleton height={120} />}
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
  if (!overlay) return null;
  const set = (patch: Partial<typeof overlay>) => setOverlay({ ...overlay, ...patch });
  return (
    <Section title="Analysis overlay">
      <div className={s.channelHead}>
        <Switch checked={overlay.visible} onChange={(visible) => set({ visible })} label="Show the analysis overlay" id="overlay-vis" />
        <span className={s.dot} style={{ background: "var(--found)" }} aria-hidden="true" />
        <label className={s.channelName} htmlFor="overlay-vis" title={label ?? undefined}>
          {label}
        </label>
      </div>
      <div className={overlay.visible ? s.gamma : `${s.gamma} ${s.dim}`}>
        <span className={s.sub}>Opacity</span>
        <Slider label="Overlay opacity" value={overlayOpacity(overlay)} onChange={(opacity) => set({ opacity })} min={0} max={1} step={0.05} ends={["see-through", "solid"]} />
      </div>
    </Section>
  );
}
