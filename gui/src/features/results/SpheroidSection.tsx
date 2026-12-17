import { useTable } from "@/api/hooks";
import type { Run, Table } from "@/api/types";
import { Skeleton } from "@/components";
import { uncalibratedAxes } from "@/features/viewer/maths";
import { ProfileChart, type XAxis } from "./ProfileChart";
import { PROFILES, profileBins, SPHEROID_PROFILE, spheroidSeries, type SpheroidProfile } from "./spheroidModel";
import { fileNamed, type ProfileSeries } from "./summaryModel";
import s from "./SummaryTab.module.css";
import { PLACEHOLDER } from "./chartMargins";

/** Each profile's horizontal axis: its bins, numbered from the core or from the top. */
const AXES: Record<SpheroidProfile, (bins: number[]) => XAxis> = {
  shell: (bins) => ({ title: `Shell, from the core (1) to the rim (${bins.length})`, noun: "shell", read: (b) => `Shell ${b}`, ticks: bins }),
  depth: (bins) => ({ title: `Depth band, from the top (1) down (${bins.length})`, noun: "depth band", read: (b) => `Band ${b}`, ticks: bins }),
};

/** Whether any file of the run recorded no voxel size on some axis (its per_file.csv voxel_size_source). */
function anyUncalibrated(perFile: Table): boolean {
  const si = perFile.columns.indexOf("voxel_size_source");
  return si >= 0 && perFile.rows.some((r) => uncalibratedAxes(String(r[si] ?? "")).size > 0);
}

/** Densities are charted in thousands: a mm³ holds hundreds of thousands of nuclei, too wide a number for the axis. */
const PER_THOUSAND = 1000;
const inThousands = (s: ProfileSeries): ProfileSeries => ({
  ...s,
  points: s.points.map((p) => ({ ...p, mean: p.mean / PER_THOUSAND, sem: p.sem === null ? null : p.sem / PER_THOUSAND })),
});

/** One profile's chart, or nothing when no condition has a value in it. */
function SpheroidChart({ table, profile, order, control, axis }: { table: Table; profile: SpheroidProfile; order: string[]; control: string | null; axis: string }) {
  const series = spheroidSeries(table, profile, order, control).map(inThousands);
  if (!series.some((sr) => sr.points.length > 0)) return null;
  return (
    <div className={s.chartCard}>
      <ProfileChart series={series} axis={axis} x={AXES[profile](profileBins(table, profile))} />
    </div>
  );
}

/**
 * Where nuclei sit in a spheroid (quant3d --spheroid-geometry): their density per shell, core to rim, and per band below
 * the spheroid's top surface, each condition's mean ± SEM over its files. Says plainly when the files record no voxel
 * size, so the densities are per cubic pixel, not per mm³.
 */
export function SpheroidSection({ run, perFile, order, control }: { run: Run; perFile: Table; order: string[]; control: string | null }) {
  const file = fileNamed(run.files, SPHEROID_PROFILE);
  const table = useTable(file?.path ?? null);
  if (!file) return null;
  const pixels = anyUncalibrated(perFile);
  const axis = pixels ? "Nuclei per million voxels" : "Thousand nuclei per mm³";
  return (
    <section className={s.section} aria-labelledby="spheroid-title">
      <h2 id="spheroid-title" className={s.h2}>
        Nuclei from core to rim
      </h2>
      <p className={s.lede}>
        Each spheroid&apos;s outline is drawn round its foreground, closing the gaps between neighbouring nuclei. Shells are equal steps of the distance in
        from that outline, scaled to the spheroid&apos;s own depth; bands are equal steps below its top surface. A density is the nuclei whose centre
        lies in a shell or band, divided by its volume. Lines: each condition&apos;s mean; shaded: ± one standard error over its files.
      </p>
      {pixels && (
        <p className={s.lede} role="note">
          Some files record no voxel size, so their densities are per voxel, not per mm³, and cannot be compared with calibrated files. The order of the
          shells still compares. Give the pixel size and z-step at Run to measure in µm.
        </p>
      )}
      {table.isPending ? (
        <Skeleton height={PLACEHOLDER.objects} />
      ) : table.isError ? (
        <p>{table.error.message}</p>
      ) : (
        <>
          {PROFILES.map((profile) => (
            <SpheroidChart key={profile} table={table.data} profile={profile} order={order} control={control} axis={axis} />
          ))}
        </>
      )}
    </section>
  );
}
