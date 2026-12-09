import clsx from "clsx";
import { RotateCcw, WandSparkles } from "lucide-react";
import { ICON } from "@/components/icon";
import { Button, Notice, Skeleton, Slider, Switch } from "@/components";
import { useHistogram } from "@/api/hooks";
import type { ChannelInfo } from "@/api/types";
import { CHANNEL_COLORS, channelCss, useApp, type ChannelColor, type ChannelDisplay } from "@/app/store";
import { fmtNumber } from "@/lib/format";
import { Histogram } from "./Histogram";
import { percentileRange } from "./maths";
import s from "./DisplayPanel.module.css";

const COLOR_NAMES: Record<ChannelColor, string> = {
  green: "Green",
  cyan: "Cyan",
  yellow: "Yellow",
  red: "Red",
  blue: "Blue",
  gray: "Grey",
};

/** Raw intensity of a display byte, from the channel's display range. */
const raw = (v: number, info: ChannelInfo) => info.display_min + (v / 255) * (info.display_max - info.display_min);

type SetChannel = (patch: Partial<ChannelDisplay>) => void;

/** The fixed palette as a radio group of colour swatches. */
function ColorSwatches({ info, display, set }: { info: ChannelInfo; display: ChannelDisplay; set: SetChannel }) {
  return (
    <div className={s.swatches} role="radiogroup" aria-label={`Colour of ${info.name}`}>
      {(Object.keys(CHANNEL_COLORS) as ChannelColor[]).map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={display.color === c}
          aria-label={COLOR_NAMES[c]}
          title={COLOR_NAMES[c]}
          className={clsx(s.swatch, display.color === c && s.swatchOn)}
          style={{ background: channelCss(c) }}
          onClick={() => set({ color: c })}
        />
      ))}
    </div>
  );
}

/** Auto-stretch from the histogram, and a reset back to the full range. */
function ContrastActions({ counts, display, set }: { counts: number[] | undefined; display: ChannelDisplay; set: SetChannel }) {
  return (
    <div className={s.contrastActions}>
      <Button
        size="sm"
        variant="quiet"
        icon={<WandSparkles {...ICON} />}
        disabled={!counts}
        title="Stretch to the 0.1–99.9 % range of this channel"
        onClick={() => {
          if (!counts) return;
          const [min, max] = percentileRange(counts, 0.001, 0.999);
          set({ min, max });
        }}
      >
        Auto
      </Button>
      <Button
        size="sm"
        variant="quiet"
        icon={<RotateCcw {...ICON} />}
        disabled={display.min === 0 && display.max === 255 && display.gamma === 1}
        title="Back to the full range and gamma 1"
        onClick={() => set({ min: 0, max: 255, gamma: 1 })}
      >
        Reset
      </Button>
    </div>
  );
}

interface ContrastProps {
  path: string;
  info: ChannelInfo;
  display: ChannelDisplay;
  set: SetChannel;
}

/** The contrast window: actions, the histogram with its handles, and the raw range. */
function ContrastSection({ path, info, display, set }: ContrastProps) {
  const hist = useHistogram(path, info.index);
  return (
    <div className={s.contrast}>
      <div className={s.contrastHead}>
        <span className={s.sub}>Contrast</span>
        <ContrastActions counts={hist.data?.counts} display={display} set={set} />
      </div>
      {hist.isPending ? (
        <Skeleton height={64} />
      ) : hist.isError ? (
        <Notice tone="error">The histogram could not be loaded: {hist.error.message}</Notice>
      ) : (
        <Histogram
          counts={hist.data.counts}
          min={display.min}
          max={display.max}
          gamma={display.gamma}
          color={channelCss(display.color)}
          label={info.name}
          onChange={(min, max) => set({ min, max })}
        />
      )}
      <div className={s.range}>
        <span>
          Min <b>{fmtNumber(raw(display.min, info))}</b>
        </span>
        <span>
          Max <b>{fmtNumber(raw(display.max, info))}</b>
        </span>
      </div>
    </div>
  );
}

/** One channel: visibility, colour, contrast window over its histogram, gamma. */
export function ChannelControls({ path, info, display }: { path: string; info: ChannelInfo; display: ChannelDisplay }) {
  const update = useApp((st) => st.updateChannel);
  const set: SetChannel = (patch) => update(info.index, patch);
  const id = `ch-${info.index}`;

  return (
    <div className={clsx(s.channel, !display.visible && s.hidden)}>
      <div className={s.channelHead}>
        <Switch checked={display.visible} onChange={(v) => set({ visible: v })} label={`Show ${info.name}`} id={`${id}-vis`} />
        <span className={s.dot} style={{ background: channelCss(display.color) }} aria-hidden="true" />
        <label className={s.channelName} htmlFor={`${id}-vis`} title={info.name}>
          {info.name}
        </label>
      </div>

      <ColorSwatches info={info} display={display} set={set} />
      <ContrastSection path={path} info={info} display={display} set={set} />

      <div className={s.gamma}>
        <span className={s.sub}>Gamma</span>
        <Slider label={`Gamma of ${info.name}`} value={display.gamma} onChange={(g) => set({ gamma: g })} min={0.2} max={3} step={0.05} ends={["brighter mid-tones", "darker"]} />
      </div>
    </div>
  );
}
