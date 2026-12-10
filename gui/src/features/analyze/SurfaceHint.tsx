import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { DepthOut } from "@/api/types";
import { Button, Notice } from "@/components";
import { startsAboveGel } from "@/lib/depthSurface";
import { basename, fileStem } from "@/lib/format";

/**
 * Depth measured from the first slice of a stack that seems to start above the gel: say so,
 * and switch the gel surface to "Detect automatically" in one click.
 */
export function SurfaceHint({ stack, onDetect }: { stack: string; onDetect: () => void }) {
  return (
    <Notice tone="warn" title="This stack seems to start above the gel">
      Its brightest slice lies well below the first, so taking the first slice as the surface also measures what is above the gel and inflates the area under the curve ({fileStem(basename(stack))}).{" "}
      <Button size="sm" onClick={onDetect}>
        Detect automatically
      </Button>
    </Notice>
  );
}

/** The hint in Explore, when the depth preview measured from the first slice peaks well below it. */
export function PreviewSurfaceHint({ out, stack, surface, onDetect }: { out: unknown; stack: string; surface: unknown; onDetect: () => void }) {
  const profile = (out as Partial<DepthOut> | undefined)?.profile;
  if (surface === "detect" || !profile || !startsAboveGel(profile.raw_mean)) return null;
  return <SurfaceHint stack={stack} onDetect={onDetect} />;
}

/** Whether a depth run's first stack, measured from its first slice, seems to start above the gel (null: not checked). */
export function useStartsAboveGel(stack: string | null, settings: Record<string, unknown>, active: boolean): boolean | null {
  const on = active && !!stack && settings.surface !== "detect";
  const channel = typeof settings.channel === "number" ? settings.channel : 0;
  const query = useQuery({
    queryKey: ["surface-check", stack, channel],
    queryFn: () => api.preview("depth", { path: stack, channel, surface: "first_slice" }) as Promise<DepthOut>,
    enabled: on,
    staleTime: Infinity,
    retry: false,
  });
  return on && query.data ? startsAboveGel(query.data.profile.raw_mean) : null;
}
