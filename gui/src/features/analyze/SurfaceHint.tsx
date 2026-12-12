import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { DepthOut } from "@/api/types";
import { Button, Notice } from "@/components";
import { startsAboveGel } from "@/lib/depthSurface";
import { basename, dirname, fileStem } from "@/lib/format";

/**
 * Depth measured from the first slice of a stack that seems to start above the sample: say so,
 * and switch the sample surface to "Detect automatically" in one click.
 */
export function SurfaceHint({
  stacks,
  onDetect,
}: {
  stacks: readonly string[];
  onDetect: () => void;
}) {
  const one = stacks.length === 1;
  // the stacks by condition and name, never a path; one stack is the one open, named already
  const names = stacks
    .map((p) => `${basename(dirname(p))} › ${fileStem(basename(p))}`)
    .join(", ");
  return (
    <Notice
      tone="warn"
      title={
        one
          ? "This stack seems to start above the sample"
          : `${stacks.length} stacks seem to start above the sample`
      }
    >
      {one ? "Its" : "Their"} brightest slice lies well below the first, so
      taking the first slice as the surface also measures what is above the sample
      and inflates the area under the curve{one ? "" : ` (${names})`}.{" "}
      <Button size="sm" onClick={onDetect}>
        Detect automatically
      </Button>
    </Notice>
  );
}

/** The hint in Explore, when the depth preview measured from the first slice peaks well below it. */
export function PreviewSurfaceHint({
  out,
  stack,
  surface,
  onDetect,
}: {
  out: unknown;
  stack: string;
  surface: unknown;
  onDetect: () => void;
}) {
  const profile = (out as Partial<DepthOut> | undefined)?.profile;
  if (surface === "detect" || !profile || !startsAboveGel(profile.raw_mean))
    return null;
  return <SurfaceHint stacks={[stack]} onDetect={onDetect} />;
}

/** The stacks of a depth run that, measured from their first slice, seem to start above the sample (each checked once, by its
    live preview): none until every stack is checked (`checking` meanwhile), so the list never changes while it is shown. */
export function useStartsAboveGel(
  stacks: readonly string[],
  settings: Record<string, unknown>,
  active: boolean,
): { above: string[]; checking: boolean } {
  const on = active && settings.surface !== "detect";
  const channel = typeof settings.channel === "number" ? settings.channel : 0;
  // a time-lapse is checked at the time the run measures (its first point, or the maximum over time), and checked
  // again once the time question is answered, so the surface question follows it
  const time = settings.time_points === "max" ? "max" : "first";
  const checks = useQueries({
    queries: stacks.map((path) => ({
      queryKey: ["surface-check", path, channel, time],
      queryFn: () =>
        api.preview("depth", {
          path,
          channel,
          surface: "first_slice",
          time_points: time,
        }) as Promise<DepthOut>,
      enabled: on,
      staleTime: Infinity,
      retry: false,
    })),
  });
  // a check that failed (a stack the preview cannot read) is settled: the run says what it cannot read apart
  const checking = on && checks.some((q) => q.isPending);
  const above = on && !checking ? stacks.filter((_, i) => {
    const d = checks[i]?.data;
    return !!d && startsAboveGel(d.profile.raw_mean);
  }) : [];
  return { above, checking };
}
