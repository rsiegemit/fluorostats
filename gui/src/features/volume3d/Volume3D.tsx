import { useMemo, useState } from "react";
import { EmptyState, Notice, Skeleton } from "@/components";
import { useMeta } from "@/api/hooks";
import { defaultChannels, useApp } from "@/app/store";
import { hasWebGL2 } from "./renderer";
import { drawnChannels } from "./transfer";
import { View3D } from "./View3D";
import s from "./Volume3D.module.css";
import { APP_NAME } from "@/lib/appName";
import { PLACEHOLDER } from "@/features/results/chartMargins";

/** The open stack as a volume in true µm proportions, with what the analysis found
    drawn inside it. Fills the viewer's canvas region when the 3D tab is on. */
export function Volume3D({ adaptive = true }: { adaptive?: boolean }) {
  const stackPath = useApp((st) => st.stackPath);
  const stored = useApp((st) => st.channels);
  const overlay = useApp((st) => st.overlay);
  const meta = useMeta(stackPath);
  const [webgl] = useState(hasWebGL2);

  const nChannels = meta.data?.shape[0] ?? 0;
  // until the viewer has set display settings for this stack, show every channel plainly
  const names = meta.data?.channels;
  const channels = useMemo(() => (stored.length === nChannels ? stored : defaultChannels(nChannels, names?.map((c) => c.name))), [stored, nChannels, names]);
  const visibleKey = channels.map((c) => (c.visible ? 1 : 0)).join("");
  // a stable list that changes only when visibility does (contrast edits must not refetch)
  const drawn = useMemo(() => drawnChannels([...visibleKey].map((v) => ({ visible: v === "1" }))), [visibleKey]);

  let body: React.ReactNode;
  if (!stackPath) {
    body = (
      <EmptyState title="No stack open">
        Open a stack from the library to see it in 3D.
      </EmptyState>
    );
  } else if (!webgl) {
    body = (
      <div className={s.center}>
        <Notice tone="warn" title="3D needs WebGL 2, which this browser has turned off">
          Switch to the Slice view to keep working, or open {APP_NAME} in a current Chrome, Edge or Firefox with hardware acceleration on.
        </Notice>
      </div>
    );
  } else if (meta.isError) {
    body = (
      <div className={s.center}>
        <Notice tone="error" title="This stack could not be read">
          {meta.error.message}
        </Notice>
      </div>
    );
  } else if (!meta.data) {
    body = (
      <div className={s.center} aria-busy="true">
        <Skeleton width={PLACEHOLDER.volume.w} height={PLACEHOLDER.volume.h} />
      </div>
    );
  } else if (meta.data.shape[1] < 2) {
    body = (
      <EmptyState title="This image has a single slice">
        3D needs a z-stack: several slices taken at different depths. Use the Slice view for single images.
      </EmptyState>
    );
  } else if (drawn.length === 0) {
    body = (
      <EmptyState title="Every channel is hidden">
        Turn on at least one channel in Display to see the stack in 3D.
      </EmptyState>
    );
  } else {
    body = <View3D key={stackPath} meta={meta.data} channels={channels} drawn={drawn} overlay={overlay} adaptive={adaptive} />;
  }
  return <div className={s.host}>{body}</div>;
}
