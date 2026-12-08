import { useCallback, useRef, useState } from "react";
import type { Settings } from "./ControlsPanel";
import { adaptQuality, QUALITY_LABEL, type AdaptiveState } from "./quality";

/** Frame timing for the renderer's `onFrame`, and the automatic step down in quality when frames are slow.
    It reads the latest values from a ref, so the renderer is not re-created when they change. */
export function useAdaptiveQuality(
  quality: Settings["quality"],
  adaptive: boolean,
  streaming: boolean,
  change: (patch: Partial<Settings>) => void,
) {
  const [qualityNote, setQualityNote] = useState<string | null>(null);
  const [frameMs, setFrameMs] = useState<number | null>(null);
  const live = useRef({ quality, adaptive, streaming: true, state: { slowFrames: 0 } as AdaptiveState });
  live.current.quality = quality;
  live.current.adaptive = adaptive;
  live.current.streaming = streaming;

  const onFrame = useCallback(
    (ms: number) => {
      setFrameMs(ms);
      const l = live.current;
      if (!l.adaptive || l.streaming) return;
      const { state, drop } = adaptQuality(l.state, l.quality, ms);
      l.state = state;
      if (drop) {
        setQualityNote(`Lowered to ${QUALITY_LABEL[drop]} to keep the view smooth on this computer.`);
        change({ quality: drop });
      }
    },
    [change],
  );

  /** A quality the user picked clears the note and restarts the slow-frame count. */
  const reset = () => {
    setQualityNote(null);
    live.current.state = { slowFrames: 0 };
  };

  return { onFrame, frameMs, qualityNote, reset };
}
