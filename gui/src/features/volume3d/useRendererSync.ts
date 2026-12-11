import { useEffect, type MutableRefObject } from "react";
import type { Mesh } from "@/api/types";
import type { ChannelDisplay } from "@/app/store";
import type { Settings } from "./ControlsPanel";
import { clipRange } from "./geometry";
import { stepsFor } from "./quality";
import type { FoundToken, VolumeRenderer } from "./renderer";
import { channelRgb, channelWindow } from "./transfer";

interface Options {
  renderer: MutableRefObject<VolumeRenderer | null>;
  ready: boolean;
  channels: ChannelDisplay[];
  drawn: number[];
  settings: Settings;
  slices: number;
  showFound: boolean;
  /** The found structures' surfaces, one per class, once built, and each class's ink. */
  meshData: readonly Mesh[] | undefined;
  meshTokens: readonly FoundToken[];
}

/** Push the channel looks, the settings and the found surface into the renderer as they change. */
export function useRendererSync({ renderer, ready, channels, drawn, settings, slices, showFound, meshData, meshTokens }: Options) {
  useEffect(() => {
    if (!ready) return;
    renderer.current?.setLooks(drawn.map((i) => ({ rgb: channelRgb(channels[i]!), window: channelWindow(channels[i]!) })));
  }, [renderer, ready, channels, drawn]);

  useEffect(() => {
    if (ready) renderer.current?.setMode(settings.mode);
  }, [renderer, ready, settings.mode]);
  useEffect(() => {
    if (ready) renderer.current?.setDensity(settings.density);
  }, [renderer, ready, settings.density]);
  useEffect(() => {
    if (ready) renderer.current?.setSteps(stepsFor(settings.quality, false), stepsFor(settings.quality, true));
  }, [renderer, ready, settings.quality]);
  useEffect(() => {
    if (ready) renderer.current?.setClip(clipRange(settings.depth[0], settings.depth[1], slices));
  }, [renderer, ready, settings.depth, slices]);
  useEffect(() => {
    if (ready) renderer.current?.setMeshStyle(settings.surface, settings.surfaceOpacity);
  }, [renderer, ready, settings.surface, settings.surfaceOpacity]);
  useEffect(() => {
    if (ready) renderer.current?.setZStretch(settings.zStretch);
  }, [renderer, ready, settings.zStretch]);
  useEffect(() => {
    if (ready) renderer.current?.setMesh(showFound && meshData ? meshData : null, meshTokens);
  }, [renderer, ready, showFound, meshData, meshTokens]);
}
